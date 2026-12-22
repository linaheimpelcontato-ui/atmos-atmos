import { dayHighlights, proposalDayTitle } from "@/components/proposal/ProposalVisualBlocks";
import { composeAudiovisual, parseAudiovisual } from "@/lib/audiovisualLine";
import { proposalLockMessage } from "@/lib/proposalLock";
import { whatsappNumber } from "@/lib/whatsapp";
import { requestedPriceBreakdown } from "@/lib/proposalBundleContract";
import { modalityLabel } from "@/lib/lodgingUnits";
import { normalizeSavedRooms, hasMissingCommission, pendingRooms, roomsPayload } from "@/lib/accommodationCalcs";
import { financeApiCommand, FinanceApiException } from "@/lib/financeApi";
import ItineraryLinesEditor, { lineOf, type ItineraryLine } from "@/components/admin/proposals/ItineraryLinesEditor";
import { useProposalTextDefaults } from "@/components/admin/settings/ProposalTextsCard";
import IncludedCardsEditor from "@/components/admin/IncludedCardsEditor";
import TripParticipantsPanel from "@/components/admin/proposals/TripParticipantsPanel";
import ContractPreviewPanel from "@/components/admin/proposals/ContractPreviewPanel";
import { EMPTY_COMPOSITION, audienceLabels, compositionFilled, compositionFrom, compositionPayload, compositionTotal, missingAudiences, splitByAudience, type GroupComposition } from "@/lib/groupComposition";
import { dayVehicleLabels, guideCost, guideSale, usesGuide4x4, waterfallGuideLimit, waterfallRequires4x4, type DayVehicle, type GuideTariff } from "@/lib/guideTariffs";
import { CALC_V1, CALC_V2, type CalculationVersion, lineTotal, money, moneyProduct, moneySum, proposalPaymentFees, type FeePayer, type PaymentMethodRates, proposalPriceTotals, proposalResultV2, supplierCommission, splitGroupTotal, resizeFixedPrice, operatingProfit, recordedCost } from "@/lib/proposalCalcs";
import { formatBRL, parseAmountInput } from "@/lib/currency";
import ProspectCombobox, { type ProposalProspect } from "@/components/admin/proposals/ProspectCombobox";
import { useEffect, useState, useMemo, useCallback, useRef, useId } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { cn } from "@/lib/utils";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { CurrencyInput } from "@/components/ui/currency-input";
import { DatePicker } from "@/components/ui/date-picker";
import { Calendar } from "@/components/ui/calendar";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Plus, Trash2, TrendingUp, Copy, Check, Car, ChevronDown, ChevronRight, GripVertical, ExternalLink, AlertCircle, AlertTriangle, Route, Heart, ClipboardList, MessageSquare, HelpCircle, PenLine, Info, CalendarIcon, ChevronsUpDown, Eye, ArrowLeft } from "lucide-react";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { AlertDialog, AlertDialogContent, AlertDialogHeader, AlertDialogTitle, AlertDialogDescription, AlertDialogFooter, AlertDialogCancel, AlertDialogAction } from "@/components/ui/alert-dialog";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import ManualWishlistForm from "@/components/admin/ManualWishlistForm";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Checkbox } from "@/components/ui/checkbox";
import { useToast } from "@/hooks/use-toast";
import { Badge } from "@/components/ui/badge";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Card, CardContent } from "@/components/ui/card";
import { DndContext, closestCenter, KeyboardSensor, PointerSensor, useSensor, useSensors, type DragEndEvent } from "@dnd-kit/core";
import { SortableContext, verticalListSortingStrategy, useSortable, arrayMove } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { addDays, format, parse, isValid, eachDayOfInterval, differenceInDays } from "date-fns";
import { ptBR } from "date-fns/locale";
import ProposalAccommodationsSection, { calcAccommodationTotals, getAccommodationVariants, type ProposalAccommodation, type ProposalRoom } from "@/components/admin/proposals/ProposalAccommodationsSection";
import { normalizeRoomConfigs } from "@/components/admin/products/RoomModalitiesEditor";
import { pricingTypeLabels } from "@/components/admin/products/shared";
import { belowMinGroup, productStatus, variationStatus } from "@/components/admin/products/catalogRules";
import ClientFavorites, { proposalRefs } from "@/components/admin/ClientFavorites";
import SignatureReviewDialog from "@/components/admin/finance/SignatureReviewDialog";
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any;
// Formatos aceitos pela finance-api: valor unitário com até 8 casas, % com até 2.
const unitAmount = (value: number) => Number((Number(value) || 0).toFixed(8));
const percentAmount = (value: number) => Number((Number(value) || 0).toFixed(2));

function NumericCell({ value, onCommit, inputMode = "decimal", className, ...props }: {
  value: number | string;
  onCommit: (v: number) => void;
  inputMode?: "decimal" | "numeric";
  className?: string;
  [k: string]: any;
}) {
  const [text, setText] = useState(String(value || ""));
  useEffect(() => { setText(String(value || "")); }, [value]);
  return (
    <Input
      {...props}
      type="text"
      inputMode={inputMode}
      className={className}
      value={text}
      onChange={(e) => { e.target.setCustomValidity(""); setText(e.target.value); }}
      onBlur={(e) => {
        const parsed = parseAmountInput(text);
        if (parsed === null) {
          e.currentTarget.setCustomValidity("Informe um número válido, por exemplo 1.470,00.");
          e.currentTarget.reportValidity();
          return;
        }
        e.currentTarget.setCustomValidity("");
        onCommit(parsed);
        setText(String(parsed || ""));
      }}
    />
  );
}

function SearchableCatalogCombobox({ value, onSelect, options, placeholder, className, size = "sm" }: {
  value: string | null;
  onSelect: (v: string) => void;
  options: { id: string; label: string; price?: number | string }[];
  placeholder: string;
  className?: string;
  size?: "sm" | "xs";
}) {
  const [open, setOpen] = useState(false);
  const selected = options.find(o => o.id === value);
  const h = size === "xs" ? "h-7" : "h-8";
  const textSize = size === "xs" ? "text-xs" : "text-xs";
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button variant="outline" role="combobox" aria-expanded={open} className={cn(`${h} ${textSize} w-full justify-between font-normal`, className)}>
          <span className="truncate">{selected ? selected.label : placeholder}</span>
          <ChevronsUpDown className="ml-1 h-3 w-3 shrink-0 opacity-50" />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-[380px] p-0 z-[9999] max-h-[320px]" align="start" onWheel={(e) => e.stopPropagation()}>
        <Command>
          <CommandInput placeholder="Buscar..." className="h-8 text-xs" />
          <CommandList className="max-h-[250px]">
            <CommandEmpty className="py-3 text-xs text-center">Nenhum resultado</CommandEmpty>
            <CommandGroup>
              {options.map(o => (
                <CommandItem key={o.id} value={`${o.label} ${o.id}`} onSelect={() => { onSelect(o.id); setOpen(false); }} className="text-xs">
                  <div className="flex items-center justify-between w-full">
                    <div className="flex items-center">
                      {value === o.id && <Check className="mr-1.5 h-3 w-3 shrink-0" />}
                      <span className={value !== o.id ? "pl-[18px]" : ""}>{o.label}</span>
                    </div>
                    {o.price !== undefined && (
                      <span className="text-[10px] text-muted-foreground ml-2">
                        {formatBRL(Number(o.price))}
                      </span>
                    )}
                  </div>
                </CommandItem>
              ))}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}

function VariationSelect({ productId, value, onSelect, catalogItems, className, numPeople }: {
  numPeople: number;
  productId: string;
  value: string | null;
  onSelect: (vId: string) => void;
  catalogItems: any[];
  className?: string;
}) {
  const product = catalogItems.find(c => c.id === productId);
  const variations = (product?.variables?.variations || []) as any[];
  if (variations.length === 0) return null;

  return (
    <Select value={value || ""} onValueChange={onSelect}>
      <SelectTrigger className={cn("h-8 text-[10px] uppercase font-bold", className)}>
        <SelectValue placeholder="Escolher opção..." />
      </SelectTrigger>
      <SelectContent>
        {variations.map(v => (
          <SelectItem key={v.id} value={v.id} className="text-xs" disabled={belowMinGroup(v, numPeople)}>
            {v.name} — {formatBRL(Number(v.unit_price))}{belowMinGroup(v, numPeople) ? ` · só para ${v.minGroup}+ pessoas` : ""}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

/** Audiovisual: entregáveis e local definidos em cada proposta (decisão #66). */
function AudiovisualFields({ value, onCommit }: { value: string | null | undefined; onCommit: (v: string) => void }) {
  const d = parseAudiovisual(value);
  const set = (patch: Partial<typeof d>) => onCommit(composeAudiovisual({ ...d, ...patch }));
  return (
    <div className="grid grid-cols-1 md:grid-cols-3 gap-1">
      <TextCell className="h-7 text-[11px]" aria-label="Entregáveis" placeholder="Entregáveis (ex.: 20 fotos, vídeo de 1 min)" value={d.deliverables} onCommit={(v) => set({ deliverables: v })} />
      <TextCell className="h-7 text-[11px]" aria-label="Local da execução" placeholder="Local da execução" value={d.place} onCommit={(v) => set({ place: v })} />
      <TextCell className="h-7 text-[11px] text-muted-foreground" placeholder="Horários, observações..." value={d.notes} onCommit={(v) => set({ notes: v })} />
    </div>
  );
}

function TextCell({ value, onCommit, className, ...props }: {
  value: string;
  onCommit: (v: string) => void;
  className?: string;
  [k: string]: any;
}) {
  const [text, setText] = useState(value || "");
  useEffect(() => { setText(value || ""); }, [value]);
  return (
    <Input
      {...props}
      type="text"
      className={className}
      value={text}
      onChange={(e) => setText(e.target.value)}
      onBlur={() => onCommit(text)}
    />
  );
}

type DayItem = {
  id?: string;
  day_number: number;
  day_label: string;
  category: string;
  item_name: string;
  value: number;
  cost: number; // internal cost (what ATMOS pays)
  comissao: number; // commission % for this item
  value_text: string;
  description: string;
  catalog_item_id: string | null;
  variation_id: string | null;
  item_index: number;
  _uid: string; // stable key for React
  vehicle_type?: string;
  qty: number;
  supplier_id?: string | null;
  // Etapa 2.2 (decisão #10)
  show_to_client?: boolean; // Mostrar ao cliente (padrão = produto Ativo)
  account_id?: string | null; // conta do plano (itens gerais)
  validated_at?: string | null; // custo validado (gravado no item)
  validation_change?: "new" | "clear"; // pedido ao servidor no próximo salvamento
};

// Itens gerais da viagem (§5.14 4.1) = itens com dia 0.
const GENERAL_DAY = 0;
const GENERAL_CATEGORY = "Itens gerais";
const LODGING_CATEGORY = "Hospedagens";
const itemPlace = (c: { day_number: number }) => c.day_number === GENERAL_DAY ? "Itens gerais" : `D${c.day_number}`;
// "Como cobrar" do catálogo (decisão #10): por pessoa, por grupo ("total"), por dia, por pessoa/dia.
const pricingTypeOf = (product: any): string => {
  const pt = product?.variables?.pricingType as string | undefined;
  if (pt) return pt;
  return product?.category === "transfer" || product?.category === "drone" ? "total" : "por_pessoa";
};
const chargeQty = (pricingType: string, people: number, days: number, general: boolean) => {
  const p = Math.max(people, 1);
  if (pricingType === "total") return 1;
  if (pricingType === "por_dia") return general ? Math.max(days, 1) : 1;
  if (pricingType === "por_pessoa_dia") return general ? p * Math.max(days, 1) : p;
  return p;
};
// Linha "por grupo" antiga: valor dividido pelo grupo (qtd = pessoas). As novas usam qtd 1.
const isLegacyGroupSplit = (cell: { qty: number }) => (cell.qty || 1) > 1;
// Colunas da linha do orçamento: Produto · Variação · Qtd · Custo un. · Venda un. · Custo total · Venda total · Lucro · NF · Cliente · ✓
const LINE_COLS = "grid-cols-[minmax(150px,1.3fr)_minmax(120px,1fr)_52px_100px_108px_88px_88px_100px_30px_30px_30px]";
const pctLabel = (pct: number | null) => pct == null ? "—" : `${pct.toFixed(1).replace(".", ",")}%`;

type CostItem = {
  id?: string;
  description: string;
  amount: number;
  days: number;
  unit_amount: number;
  account_id: string | null;
  supplier_id: string | null;
};

type AtmosInternalCost = { description: string; amount: number; days: number; unit_amount: number };

type AtmosService = {
  price_per_person_day: number;
  description: string;
  internal_costs: AtmosInternalCost[];
};

type GuidePriceRow = {
  guide_id: string;
  product_id: string;
  is_active: boolean;
  price_car_1: number;
  price_car_2: number;
  price_car_3plus: number;
  price_4x4_1: number;
  price_4x4_2: number;
  price_4x4_3plus: number;
};

const DEFAULT_CATEGORIES = ["Cachoeira/Ingressos", "Experiências", "Hospedagens", "Serviços", "Guia ATMOS"];

const statusOptions = [
  { value: "draft", label: "Rascunho" },
  { value: "sent", label: "Enviada" },
  { value: "negotiating", label: "Negociando" },
  { value: "approved", label: "Aprovada" },
  { value: "rejected", label: "Rejeitada" },
  { value: "expired", label: "Expirada" },
];

const contractStatusOptions = [
  { value: "none", label: "—" },
  { value: "pending", label: "Pendente" },
  { value: "sent", label: "Enviado" },
  { value: "signed", label: "Assinado" },
];

const paymentStatusOptions = [
  { value: "none", label: "—" },
  { value: "pending", label: "Pendente" },
  { value: "partial", label: "Parcial" },
  { value: "paid", label: "Pago" },
];

const CATEGORY_COLORS: Record<string, string> = {
  "Cachoeira/Ingressos": "bg-blue-600",
  "Experiências": "bg-teal-500",
  "Hospedagens": "bg-purple-600",
  "Serviços": "bg-rose-500",
  "Guia ATMOS": "bg-amber-500",
};

const LEGACY_CATEGORY_MAP: Record<string, string> = {
  "Ingresso": "Cachoeira/Ingressos",
  "Cachoeira": "Cachoeira/Ingressos",
  "Cachoeira / Ingressos": "Cachoeira/Ingressos",
  "Cachoeira / Ingresso": "Cachoeira/Ingressos",
  "Guia": "Guia ATMOS",
  "Guia ATMOS": "Guia ATMOS",
  "Refeição": "Serviços",
  "Gastronomia": "Serviços",
  "Lanche Trilha": "Serviços",
  "Transfer": "Serviços",
  "Experiência": "Experiências",
  "Hospedagem": "Hospedagens",
};

// Custo do guia por guia × cachoeira; venda pela tabela única de tarifas (§5.14 2.2–2.4, decisão #12). Ver src/lib/guideTariffs.ts.
const getGuidePrice = (gwp: GuidePriceRow, vehicleType: string, qty: number): number => guideCost(gwp, vehicleType, qty);

const newDayItem = (dayNum: number, cat: string, itemIdx: number, numPeople: number): DayItem => ({
  day_number: dayNum, day_label: `Dia ${dayNum}`, category: cat,
  item_name: "", value: 0, cost: 0, comissao: 0, value_text: "", description: "",
  catalog_item_id: null, variation_id: null, item_index: itemIdx, qty: numPeople,
  _uid: Math.random().toString(36).substr(2, 9),
  show_to_client: true, account_id: null, validated_at: null,
});

// ─── Sortable Item Component ──────────────────────────────────────
const SortableItem = ({ id, children }: { id: string; children: React.ReactNode }) => {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id });
  const style = { transform: CSS.Transform.toString(transform), transition, opacity: isDragging ? 0.5 : 1 };
  return (
    <div ref={setNodeRef} style={style} className="relative">
      <div className="flex items-center gap-1">
        <button type="button" {...attributes} {...listeners} className="cursor-grab active:cursor-grabbing shrink-0 p-1 text-muted-foreground hover:text-foreground touch-none">
          <GripVertical className="h-4 w-4" />
        </button>
        <div className="flex-1">{children}</div>
      </div>
    </div>
  );
};

// ─── Multi-select Replicate Popover ───────────────────────────────
const ReplicatePopover = ({ cell, numDays, dayNum, onReplicate }: { 
  cell: DayItem; 
  numDays: number; 
  dayNum: number;
  onReplicate: (targetDays: number[]) => void;
}) => {
  const [selected, setSelected] = useState<number[]>([]);
  const otherDays = Array.from({ length: numDays }, (_, i) => i + 1).filter((d) => d !== dayNum);
  const allSelected = otherDays.length > 0 && otherDays.every((d) => selected.includes(d));
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button variant="ghost" size="icon" className="h-6 w-6 text-muted-foreground hover:text-primary">
          <Copy className="h-3 w-3" />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-56 p-3 space-y-3" align="end">
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold">Replicar item para:</span>
            <Button type="button" variant="link" className="h-auto p-0 text-[10px]" onClick={() => setSelected(allSelected ? [] : otherDays)}>
              {allSelected ? "Limpar" : "Todos"}
            </Button>
          </div>
          <div className="grid grid-cols-4 gap-1">
            {otherDays.map((d) => (
              <Button key={d} type="button" variant={selected.includes(d) ? "default" : "outline"} size="sm" className="h-7 text-[10px]" onClick={() => setSelected((prev) => prev.includes(d) ? prev.filter((x) => x !== d) : [...prev, d])}>
                D{d}
              </Button>
            ))}
          </div>
        </div>
        {selected.length > 0 && (
          <Button type="button" size="sm" className="w-full text-xs" onClick={() => { onReplicate(selected); setSelected([]); }}>
            Aplicar ({selected.length})
          </Button>
        )}
      </PopoverContent>
    </Popover>
  );
};

const VehicleReplicatePopover = ({ 
  dayNum, 
  vehicleType, 
  numDays, 
  onApply 
}: { 
  dayNum: number; 
  vehicleType: string; 
  numDays: number;
  onApply: (targetDays: number[]) => void;
}) => {
  const [selected, setSelected] = useState<number[]>([]);
  const otherDays = Array.from({ length: numDays }, (_, i) => i + 1).filter((d) => d !== dayNum);
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button variant="ghost" size="icon" className="h-6 w-6 text-muted-foreground hover:text-primary">
          <Copy className="h-3 w-3" />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-56 p-3 space-y-3" align="end">
        <div className="space-y-2">
          <span className="text-xs font-semibold">Aplicar este transporte para:</span>
          <div className="grid grid-cols-4 gap-1">
            {otherDays.map((d) => (
              <Button key={d} type="button" variant={selected.includes(d) ? "default" : "outline"} size="sm" className="h-7 text-[10px]" onClick={() => setSelected((prev) => prev.includes(d) ? prev.filter((x) => x !== d) : [...prev, d])}>
                D{d}
              </Button>
            ))}
          </div>
        </div>
        {selected.length > 0 && (
          <Button type="button" size="sm" className="w-full text-xs" onClick={() => { onApply(selected); setSelected([]); }}>
            Aplicar ({selected.length})
          </Button>
        )}
      </PopoverContent>
    </Popover>
  );
};

export default function ProposalFormDialog({
  open,
  onOpenChange,
  proposalId,
  segment,
  initialProspectId,
  initialItineraryId,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  proposalId: string | null;
  segment: "b2c" | "b2b";
  initialProspectId?: string | null;
  /** Decisão #44: "Criar proposta a partir deste roteiro" — id do produto do roteiro pronto. */
  initialItineraryId?: string | null;
}) {
  const { toast } = useToast();
  const qc = useQueryClient();

  const [title, setTitle] = useState("");
  const [status, setStatus] = useState("draft");
  const [contractStatus, setContractStatus] = useState<string | null>(null);
  const [paymentStatus, setPaymentStatus] = useState<string | null>(null);
  const [prospectId, setProspectId] = useState<string | null>(null);
  const [sellerId, setSellerId] = useState<string | null>(null);
  const [numPeople, setNumPeople] = useState(1);
  const [numCourtesies, setNumCourtesies] = useState(0);
  const [numDays, setNumDays] = useState(1);
  const [groupComposition, setGroupComposition] = useState<GroupComposition>(EMPTY_COMPOSITION);
  const [notes, setNotes] = useState("");
  const [validUntil, setValidUntil] = useState("");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [discountPercent, setDiscountPercent] = useState(0);
  const [discountFixed, setDiscountFixed] = useState(0);
  const [taxPercent, setTaxPercent] = useState(0);
  // Regra de cálculo gravada (decisão #8): aprovada/contrato assinado mantém a sua; o resto usa a v2 ao salvar.
  // Versão otimista da proposta (finance-api): o salvamento recusa se outra pessoa salvou antes.
  const [financeVersion, setFinanceVersion] = useState<number | null>(null);
  const [loadedLifecycle, setLoadedLifecycle] = useState<{ status: string; contract: string | null; payment: string | null } | null>(null);
  const [storedCalc, setStoredCalc] = useState<{ version: CalculationVersion; locked: boolean; status: string; total: number } | null>(null);
  const [categories, setCategories] = useState<string[]>(DEFAULT_CATEGORIES);
  const [grid, setGrid] = useState<DayItem[]>([]);
  const [identityLoadedFor, setIdentityLoadedFor] = useState<string | null>(null);
  const [newCategory, setNewCategory] = useState("");
  const [language, setLanguage] = useState("pt");
  const [shareToken, setShareToken] = useState<string | null>(null);
  const [savedSlug, setSavedSlug] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  // Decisão #34: publicar pelo editor e atalho de WhatsApp com o link.
  const [publishedAt, setPublishedAt] = useState<string | null>(null);
  const [publishing, setPublishing] = useState(false);
  // Decisão #36: itinerário editável por dia (só os dias que a ATMOS editou; os outros mostram as linhas sugeridas).
  const [itineraryLines, setItineraryLines] = useState<Record<number, ItineraryLine[]>>({});
  const [itineraryDirty, setItineraryDirty] = useState(false);
  // Decisão #66: título do dia e "Neste dia" (uma linha por destaque) só desta proposta.
  const [dayDisplay, setDayDisplay] = useState<Record<number, { title: string; highlights: string }>>({});
  const [dayDisplayDirty, setDayDisplayDirty] = useState(false);
  // Decisão #36: textos da proposta (vazio = usa o padrão de Configurações).
  const { data: textDefaults = [] } = useProposalTextDefaults();
  const [proposalTexts, setProposalTexts] = useState<Record<string, string>>({});
  const [textsDirty, setTextsDirty] = useState(false);
  const { data: proposalOpen } = useQuery<{ first_opened_at: string; last_opened_at: string; open_count: number } | null>({
    queryKey: ["proposal-open", proposalId],
    enabled: !!proposalId,
    queryFn: async () => {
      const { data } = await (supabase as any).from("proposal_opens").select("first_opened_at, last_opened_at, open_count").eq("proposal_id", proposalId).maybeSingle();
      return data ?? null;
    },
  });
  const [openDays, setOpenDays] = useState<Record<number, boolean>>({});
  const [itineraryType, setItineraryType] = useState<"personalizado" | "pronto">("personalizado");
  const [onlyPendingValidation, setOnlyPendingValidation] = useState(false);
  const [pendingValidationConfirm, setPendingValidationConfirm] = useState(false);
  // §5.14 1.1: mudança de datas que apaga dias com itens espera confirmação.
  const [pendingDates, setPendingDates] = useState<{ start: string; end: string; days: number; lost: DayItem[] } | null>(null);
  const [selectedItineraryId, setSelectedItineraryId] = useState<string | null>(null);
  const [dayDescriptions, setDayDescriptions] = useState<Record<number, string>>({});
  const [wishlistSheetOpen, setWishlistSheetOpen] = useState(false);
  const [feedbackSheetOpen, setFeedbackSheetOpen] = useState(false);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [wishlistData, setWishlistData] = useState<any>(null);
  const [wishlistLoading, setWishlistLoading] = useState(false);
  const [proposalAccommodations, setProposalAccommodations] = useState<ProposalAccommodation[]>([]);

  const [dayVehicleType, setDayVehicleType] = useState<Record<number, string>>({});
  const [isDirty, setIsDirty] = useState(false);
  const [showExitConfirm, setShowExitConfirm] = useState(false);
  const proposalFormId = useId();
  const proposalFormRef = useRef<HTMLFormElement>(null);
  // Etapa 2.3 (§5.14 7.1): cada parcela pode ter forma, nº de parcelas no cartão e quem paga a taxa (null = a definir).
  type PaymentInstallment = { label: string; percent: number; due_rule: string; payment_method_id?: string | null; card_installments?: number | null; fee_payer?: FeePayer };
  const DEFAULT_B2B_PAYMENT_TERMS: PaymentInstallment[] = [
    { label: "Pré Reserva", percent: 10, due_rule: "on_booking" },
    { label: "Confirmação da Reserva", percent: 40, due_rule: "3_months_before" },
    { label: "Pagamento Final", percent: 50, due_rule: "7_days_before" },
  ];
  const [paymentTerms, setPaymentTerms] = useState<PaymentInstallment[]>([]);
  const [signatureReviewId, setSignatureReviewId] = useState<string | null>(null);

  const [partnerCommission, setPartnerCommission] = useState(0);
  const [costItems, setCostItems] = useState<CostItem[]>([]);
  const [costAccounts, setCostAccounts] = useState<{ id: string; code: string; name: string }[]>([]);
  const [costSuppliers, setCostSuppliers] = useState<{ id: string; name: string; is_active?: boolean; issues_invoice?: boolean | null }[]>([]);

  const [atmosService, setAtmosService] = useState<AtmosService>({
    price_per_person_day: 0,
    description: "",
    internal_costs: [],
  });

  // Track previous numPeople to detect changes
  const [prevNumPeople, setPrevNumPeople] = useState(1);
  // Skip normalization on initial grid load from DB
  const gridJustLoadedRef = useRef(false);
  // Track items whose sale value was manually edited (key = `${day_number}_${item_index}`)
  const manualValueKeysRef = useRef<Set<string>>(new Set());

  // Decisão #66: com o contrato assinado o conteúdo aprovado não muda (o banco também recusa); só o andamento é editável.
  const contentLocked = !!proposalId && ["signed", "cancelled"].includes(loadedLifecycle?.contract ?? "");

  // Initialize days: open for new proposals, collapsed for existing
  useEffect(() => {
    const map: Record<number, boolean> = {};
    // Proposta travada abre com os dias à mostra: o botão de recolher fica dentro do conteúdo desligado.
    for (let d = 1; d <= numDays; d++) map[d] = !proposalId || contentLocked;
    setOpenDays(map);
  }, [numDays, proposalId, contentLocked]);

  // Parâmetros da proposta (Configurações → Financeiro): imposto padrão e lucro mínimo.
  const { data: proposalParams } = useQuery({
    queryKey: ["finance-proposal-parameters"],
    queryFn: async () => {
      const { data, error } = await db.from("finance_proposal_parameters").select("default_tax_percent, min_profit_percent").maybeSingle();
      if (error) throw error;
      return data as { default_tax_percent: number | null; min_profit_percent: number | null } | null;
    },
    staleTime: 5 * 60 * 1000,
  });
  const { data: prospects = [] } = useQuery({
    queryKey: ["prospects-segment", segment],
    queryFn: async () => {
      const { data, error } = await supabase.from("prospects").select("id, name, email, phone, company_name").eq("segment", segment).order("name").order("id");
      if (error) throw error;
      return (data || []) as ProposalProspect[];
    },
  });

  const { data: sellers = [] } = useQuery({
    queryKey: ["sellers-active"],
    queryFn: async () => {
      const { data } = await db.from("sellers").select("id, name").eq("is_active", true).order("name");
      return (data || []) as { id: string; name: string }[];
    },
  });

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data: catalogItems = [] } = useQuery<any[]>({
    queryKey: ["products-catalog"],
    queryFn: async () => {
      const { data } = await db.from("products").select("*").order("name");
      return data || [];
    },
  });

  // Fetch guide_waterfall_prices
  const { data: guideWaterfallPrices = [] } = useQuery<GuidePriceRow[]>({
    queryKey: ["guide-waterfall-prices-all"],
    queryFn: async () => {
      const { data } = await db.from("guide_waterfall_prices").select("guide_id, product_id, is_active, price_car_1, price_car_2, price_car_3plus, price_4x4_1, price_4x4_2, price_4x4_3plus").eq("is_active", true);
      return data || [];
    },
  });

  useEffect(() => {
    db.from("chart_of_accounts").select("id, code, name").eq("is_active", true).order("code").then(({ data }: any) => {
      setCostAccounts(data || []);
    });
    db.from("suppliers").select("id, name, is_active, issues_invoice").order("name").then(({ data }: any) => {
      setCostSuppliers(data || []);
    });
  }, []);

  // Formas de pagamento (Configurações → Formas de pagamento), para a taxa de cada parcela.
  const { data: paymentMethods = [] } = useQuery<(PaymentMethodRates & { name: string; is_active: boolean; fee_payer: FeePayer })[]>({
    queryKey: ["finance-payment-methods-editor"],
    queryFn: async () => {
      const { data, error } = await db.from("finance_payment_methods").select("id, name, fee_percent, fee_fixed, installment_fees, fee_payer, is_active").order("name");
      if (error) throw error;
      return data || [];
    },
    staleTime: 5 * 60 * 1000,
  });

  // Tabela única de tarifas de venda do guia (Produtos → Cachoeiras → Tarifas dos guias).
  const { data: guideTariffs = [] } = useQuery<GuideTariff[]>({
    queryKey: ["guide-tariffs"],
    queryFn: async () => {
      const { data, error } = await db.from("guide_tariffs").select("tier, vehicle, pax, price");
      if (error) throw error;
      return data || [];
    },
    staleTime: 5 * 60 * 1000,
  });
  const getGuideSalePrice = (product: any, vehicleType: string, qty: number): number => guideSale(guideTariffs, product, vehicleType, qty).price;

  // Conta padrão pela categoria do produto (Configurações → Contas por categoria).
  const { data: categoryAccountMap = new Map<string, string | null>() } = useQuery({
    queryKey: ["finance-category-account-map"],
    queryFn: async () => {
      const [{ data: map }, { data: cats }] = await Promise.all([
        db.from("finance_product_category_map").select("product_type, product_category, category_key"),
        db.from("finance_category_accounts").select("key, account_id"),
      ]);
      const accountByKey = new Map<string, string | null>((cats || []).map((c: any) => [c.key, c.account_id]));
      return new Map<string, string | null>((map || []).map((m: any) => [`${m.product_type}|${m.product_category || ""}`, accountByKey.get(m.category_key) ?? null]));
    },
    staleTime: 5 * 60 * 1000,
  });
  const defaultAccountFor = (product: any): string | null => {
    if (!product) return null;
    const key = `${product.type}|${product.type === "service" ? (product.category || "") : ""}`;
    return categoryAccountMap.get(key) ?? null;
  };

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data: guides = [] } = useQuery<any[]>({
    queryKey: ["guides-active-full"],
    queryFn: async () => {
      const { data } = await db.from("guides").select("id, name, daily_rate, has_4x4, vehicle_seats, limit_4x4, supplier_id").eq("is_active", true).order("name");
      return data || [];
    },
  });

  // Feedback messages for this proposal
  const { data: feedbackMessages = [] } = useQuery<{ id: string; type: string; content: string; created_at: string; is_resolved: boolean }[]>({
    queryKey: ["proposal-feedback-messages", proposalId],
    enabled: !!proposalId,
    queryFn: async () => {
      const { data } = await db.from("proposal_feedback").select("id, type, content, created_at, is_resolved").eq("proposal_id", proposalId).order("created_at", { ascending: true });
      return (data || []) as any[];
    },
  });

  // §5.14 1.1 (decisão #12): os dias vêm de Início e Fim (dias = noites + 1). Só muda quando o usuário troca as datas.
  const tripDaysFor = (start: string, end: string): number | null => {
    if (!start || !end) return null;
    const s0 = parse(start, "yyyy-MM-dd", new Date());
    const e0 = parse(end, "yyyy-MM-dd", new Date());
    if (!isValid(s0) || !isValid(e0) || e0 <= s0) return null;
    return differenceInDays(e0, s0) + 1;
  };
  const applyTripDays = (days: number) => {
    setGrid(g => g.filter(cell => cell.day_number <= days));
    setNumDays(days);
  };
  const changeTripDates = (start: string, end: string) => {
    const days = tripDaysFor(start, end);
    if (days && days < numDays) {
      const lost = grid.filter(c => c.day_number > days && !!(c.catalog_item_id || c.item_name?.trim() || c.value > 0));
      if (lost.length > 0) { setPendingDates({ start, end, days, lost }); return; }
    }
    setStartDate(start); setEndDate(end);
    if (days) applyTripDays(days);
  };

  const toggleFeedbackResolved = async (feedbackId: string, resolved: boolean) => {
    await db.from("proposal_feedback").update({ is_resolved: resolved }).eq("id", feedbackId);
    qc.invalidateQueries({ queryKey: ["proposal-feedback-messages", proposalId] });
    qc.invalidateQueries({ queryKey: ["proposal-feedback-counts"] });
    qc.invalidateQueries({ queryKey: ["pill-feedback-groups"] });
  };

  const gwpMap = useMemo(() => {
    const m = new Map<string, GuidePriceRow>();
    guideWaterfallPrices.forEach((r) => m.set(`${r.guide_id}__${r.product_id}`, r));
    return m;
  }, [guideWaterfallPrices]);

  const getEffectiveCost = useCallback((cell: DayItem) => {
    // Validação de custo agora fica no próprio item (decisão #10): não existe "custo real" separado.
    // 2. Proposal's own cost → source of truth for existing proposals
    const savedCost = recordedCost(cell.cost);
    if (savedCost !== undefined) return savedCost;

    // 3. Catalog fallback (only useful for brand-new items with no cost yet)
    if (cell.catalog_item_id) {
      if (cell.category === "Guia ATMOS") {
        const waterfallId = (() => {
          const cachoeiraItems = grid.filter(
            (c) => c.day_number === cell.day_number && c.category === "Cachoeira/Ingressos" && c.catalog_item_id
          );
          return cachoeiraItems.length > 0 ? cachoeiraItems[0].catalog_item_id : null;
        })();
        if (waterfallId) {
          const gwp = gwpMap.get(`${cell.catalog_item_id}__${waterfallId}`);
          if (gwp) {
            const vt = dayVehicleType[cell.day_number] || "carroTurista";
            const liveCost = getGuidePrice(gwp, vt, cell.qty || 1);
            if (liveCost > 0) return liveCost;
          }
        }
      } else {
        const product = catalogItems.find((c: any) => c.id === cell.catalog_item_id);
        if (product) {
          if (cell.variation_id) {
            const vars = (product.variables || {}) as Record<string, any>;
            const variation = (vars.variations || []).find((v: any) => v.id === cell.variation_id);
            if (variation && Number(variation.cost_price) > 0) {
              const fixed = vars.pricingType === "total" || (!vars.pricingType && ["transfer", "drone"].includes(product.category));
              return Number(variation.cost_price) / (fixed ? (cell.qty || 1) : 1);
            }
          }
          const vars = (product.variables || {}) as Record<string, unknown>;
          const isTransferOrDrone = product.category === "transfer" || product.category === "drone";
          const pricingType = (vars.pricingType as string) || (isTransferOrDrone ? "total" : "");
          let cost = Number(product.cost_price) || 0;
          if (pricingType === "total" && numPeople > 0 && cost > 0) {
            cost = cost / (cell.qty || 1);
          }
          if (cost > 0) return cost;
        }
      }
    }

    // 4. Final fallback
    return cell.cost;
  }, [catalogItems, gwpMap, dayVehicleType, numPeople, grid]);

  // Build lookup: productId → Set of guideIds that serve it
  const waterfallGuideMap = useMemo(() => {
    const m = new Map<string, Set<string>>();
    guideWaterfallPrices.forEach((r) => {
      if (!m.has(r.product_id)) m.set(r.product_id, new Set());
      m.get(r.product_id)!.add(r.guide_id);
    });
    return m;
  }, [guideWaterfallPrices]);

  const getCellItems = useCallback(
    (dayNum: number, cat: string) =>
      grid.filter((c) => c.day_number === dayNum && c.category === cat).sort((a, b) => a.item_index - b.item_index),
    [grid]
  );

  // Get the waterfall product_id selected in a given day
  const getWaterfallForDay = useCallback(
    (dayNum: number): string | null => {
      const cachoeiraItems = grid.filter(
        (c) => c.day_number === dayNum && c.category === "Cachoeira/Ingressos" && c.catalog_item_id
      );
      return cachoeiraItems.length > 0 ? cachoeiraItems[0].catalog_item_id : null;
    },
    [grid]
  );

  // Proposta nova já vem com o imposto padrão dos parâmetros (§5.14 item 6: 11% por dentro).
  // Se os parâmetros chegam depois de abrir uma proposta nova ainda intocada.
  useEffect(() => {
    const tax = proposalParams?.default_tax_percent;
    if (open && !proposalId && !isDirty && tax != null) setTaxPercent(Number(tax));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- só quando os parâmetros chegam
  }, [proposalParams?.default_tax_percent]);

  const initializeGrid = useCallback(() => {
    // For new proposals, don't pre-populate — just trim grid to current numDays
    setGrid(g => g.filter(item => item.day_number <= numDays));
  }, [numDays]);

  useEffect(() => {
    if (!open) return;
    if (!proposalId) {
      const prospectName = initialProspectId ? prospects.find(p => p.id === initialProspectId)?.name : null;
      setTitle(prospectName ? `Proposta — ${prospectName}` : ""); setStatus("draft"); setContractStatus(null); setPaymentStatus(null); setProspectId(initialProspectId || null); setSellerId(null);
      setNumPeople(1); setPrevNumPeople(1); setNumCourtesies(0); setNumDays(1); setGroupComposition(EMPTY_COMPOSITION); setNotes(""); setValidUntil("");
      setStartDate(""); setEndDate("");
      setDiscountPercent(0); setDiscountFixed(0); setTaxPercent(Number(proposalParams?.default_tax_percent ?? 0)); setStoredCalc(null); setFinanceVersion(null); setLoadedLifecycle(null);
      setCategories(DEFAULT_CATEGORIES);
      setGrid([]); setDayVehicleType({});
      setPartnerCommission(0);
      setLanguage("pt"); setShareToken(null); setSavedSlug(null); setCopied(false); setItineraryLines({}); setItineraryDirty(false); setPublishedAt(null); setProposalTexts({}); setTextsDirty(false);
      setCostItems([]);
      setAtmosService({ price_per_person_day: 0, description: "", internal_costs: [] });
      setDayDescriptions({});
      setPaymentTerms(segment === "b2b" ? [...DEFAULT_B2B_PAYMENT_TERMS] : []);
      setProposalAccommodations([]);
      setIsDirty(false);
      return;
    }
    setIdentityLoadedFor(null);
    (async () => {
      const { data: prop } = await supabase.from("proposals").select("*").eq("id", proposalId).single();
      if (prop) {
        setTitle(prop.title);
        setStatus(prop.status);
        setContractStatus((prop as any).contract_status || null);
        setPaymentStatus((prop as any).payment_status || null);
        setProspectId(prop.prospect_id);
        setSellerId((prop as any).seller_id || null);
        const np = (prop as any).num_people || 1;
        setNumPeople(np);
        setPrevNumPeople(np);
        setNumDays((prop as any).num_days || 1);
        setGroupComposition(compositionFrom((prop as any).group_composition));
        setNotes(prop.notes || "");
        setValidUntil(prop.valid_until || "");
        setStartDate((prop as any).start_date || "");
        setEndDate((prop as any).end_date || "");
        setDiscountPercent(Number(prop.discount_percent));
        setDiscountFixed(Number(prop.discount_fixed));
        setTaxPercent(Number(prop.tax_percent));
        setFinanceVersion(Number((prop as any).finance_version));
        setLoadedLifecycle({ status: prop.status, contract: (prop as any).contract_status || null, payment: (prop as any).payment_status || null });
        setStoredCalc({
          version: (prop as any).calculation_version === CALC_V1 ? CALC_V1 : CALC_V2,
          locked: ["approved", "accepted"].includes(prop.status) || ["signed", "cancelled"].includes((prop as any).contract_status),
          status: prop.status,
          total: Number(prop.total) || 0,
        });
        setLanguage((prop as any).language || "pt");
        setShareToken((prop as any).share_token || null);
        setSavedSlug((prop as any).slug || null);
        setPublishedAt((prop as any).published_at || null);
        const pt2 = (prop as any).payment_terms;
        if (pt2 && pt2.installments) {
          setPaymentTerms(pt2.installments);
        } else if (segment === "b2b") {
          setPaymentTerms([...DEFAULT_B2B_PAYMENT_TERMS]);
        } else {
          setPaymentTerms([]);
        }
        const as = (prop as any).atmos_service;
        if (as) {
          setAtmosService({ price_per_person_day: Number(as.price_per_person_day) || 0, description: as.description || "", internal_costs: (as.internal_costs || []).map((ic: any) => ({ description: ic.description || "", amount: Number(ic.amount) || 0, days: ic.days || 1, unit_amount: ic.unit_amount !== undefined ? Number(ic.unit_amount) : (Number(ic.amount) || 0) })) });
          setNumCourtesies(as.num_courtesies || 0);
          setPartnerCommission(Number(as.seller_commission_percent) || 0);
        }
      }
      const { data: dayItems, error: identityLoadError } = await db.from("proposal_day_items").select("*").eq("proposal_id", proposalId).order("day_number, item_index");
      if (identityLoadError || !dayItems) {
        toast({ title: "Não foi possível carregar a identidade dos itens", description: "Reabra a proposta antes de salvar.", variant: "destructive" });
        return;
      }
      setIdentityLoadedFor(proposalId);
      if (dayItems.length === 0) { setGrid([]); setDayVehicleType({}); }
      if (dayItems.length > 0) {
        const cats = [...new Set(dayItems.map((d: any) => d.category))] as string[];
        // Map legacy categories to new names
        const mappedCats = cats.map((c) => LEGACY_CATEGORY_MAP[c] || c);
        const merged = [...new Set([...mappedCats, ...DEFAULT_CATEGORIES])].filter(c => c !== GENERAL_CATEGORY);
        setCategories(merged);
        const vtMap: Record<number, string> = {};
        dayItems.forEach((d: any) => {
          if (d.vehicle_type && d.vehicle_type !== 'carroTurista') {
            vtMap[d.day_number] = d.vehicle_type;
          }
        });
        setDayVehicleType(vtMap);
        const loaded = dayItems.map((d: any) => ({
          id: d.id,
          day_number: d.day_number,
          day_label: d.day_label || `Dia ${d.day_number}`,
          category: LEGACY_CATEGORY_MAP[d.category] || d.category,
          item_name: d.item_name || "",
          value: Number(d.value) || 0,
          cost: Number(d.cost_price) || 0,
          comissao: Number(d.commission_percent) || 0,
          value_text: d.value_text || "",
          description: d.description || "",
          catalog_item_id: d.catalog_item_id,
          variation_id: d.variation_id || null,
          item_index: d.item_index || 0,
          _uid: d.id || Math.random().toString(36).substr(2, 9),
          vehicle_type: d.vehicle_type || undefined,
          qty: d.quantity || 1,
          supplier_id: d.supplier_id || null,
          show_to_client: d.show_to_client !== false,
          account_id: d.account_id || null,
          validated_at: d.cost_validated_at || null,
        }));
        gridJustLoadedRef.current = true;
        // Detect manually-edited values: compare saved value vs catalog expected value
        const manualKeys = new Set<string>();
        if (catalogItems.length > 0) {
          loaded.forEach(item => {
            if (!item.catalog_item_id) return;
            const prod = catalogItems.find((c: any) => c.id === item.catalog_item_id);
            if (!prod) return;
            const vars = (prod.variables || {}) as Record<string, unknown>;
            const isTransferOrDrone = (prod.category === "transfer" || prod.category === "drone");
            const pricingType = (vars.pricingType as string) || (isTransferOrDrone ? "total" : "");
            const savedValue = item.value || 0;
            if (pricingType === "total" && numPeople > 0) {
              const expectedValue = (Number(prod.unit_price) / numPeople);
              if (Math.abs(savedValue - expectedValue) > 0.01) {
                manualKeys.add(`${item.day_number}_${item.item_index}`);
              }
            } else if (item.category === "Guia ATMOS") {
              // Guide items: mark as manual if value differs from catalog default
              const catalogValue = Number(prod.unit_price) || 0;
              if (Math.abs(savedValue - catalogValue) > 0.01) {
                manualKeys.add(`${item.day_number}_${item.item_index}`);
              }
            }
          });
        }
        manualValueKeysRef.current = manualKeys;
        setGrid(loaded);
      }
      const { data: costsData } = await db.from("proposal_costs").select("*").eq("proposal_id", proposalId);
      if (costsData && costsData.length > 0) {
        setCostItems(costsData.map((c: any) => ({ id: c.id, description: c.description, amount: Number(c.amount), days: 1, unit_amount: Number(c.amount), account_id: c.account_id, supplier_id: c.supplier_id || null })));
      }
      // Itinerário do dia (decisão #36)
      {
        const [{ data: itLines }, { data: itDays }] = await Promise.all([
          db.from("proposal_itinerary_lines").select("day_number, position, time_label, text, item_id").eq("proposal_id", proposalId).order("day_number").order("position"),
          db.from("proposal_itinerary_days").select("day_number").eq("proposal_id", proposalId),
        ]);
        const map: Record<number, ItineraryLine[]> = {};
        (itDays || []).forEach((d: any) => { map[d.day_number] = []; });
        (itLines || []).forEach((l: any) => { (map[l.day_number] ||= []).push(lineOf(l.text, l.item_id ?? null, l.time_label ?? "")); });
        setItineraryLines(map);
        setItineraryDirty(false);
        const { data: display } = await db.from("proposal_day_display").select("day_number, title, highlights").eq("proposal_id", proposalId);
        setDayDisplay(Object.fromEntries((display || []).map((d: any) => [d.day_number, { title: d.title ?? "", highlights: (d.highlights ?? []).join("\n") }])));
        setDayDisplayDirty(false);
        const { data: texts } = await db.from("proposal_texts").select("key, text").eq("proposal_id", proposalId);
        setProposalTexts(Object.fromEntries((texts || []).map((x: any) => [x.key, x.text])));
        setTextsDirty(false);
      }
      // Load day descriptions
      const { data: dayDescs } = await db.from("proposal_days").select("day_number, description").eq("proposal_id", proposalId);
      if (dayDescs && dayDescs.length > 0) {
        const map: Record<number, string> = {};
        dayDescs.forEach((d: any) => { map[d.day_number] = d.description || ""; });
        setDayDescriptions(map);
      } else {
        setDayDescriptions({});
      }
      // Load proposal accommodations
      const { data: accData } = await db.from("proposal_accommodations").select("*").eq("proposal_id", proposalId);
      if (accData && accData.length > 0) {
        const loadedAccs: ProposalAccommodation[] = accData.map((a: any) => {
          const product = catalogItems.find((c: any) => c.id === a.product_id);
          const catalogConfigs = product ? normalizeRoomConfigs((product.variables || {}).room_modalities) : [];
          const unit_configs = normalizeSavedRooms(a.rooms);
          const vars = (product?.variables || {}) as Record<string, unknown>;
          const commPct = Number(vars.comissao) || 0;
          return {
            id: a.id,
            product_id: a.product_id,
            product_name: product?.name || "Hospedagem",
            checkin_date: a.checkin_date || "",
            checkout_date: a.checkout_date || "",
            num_nights: a.num_nights || 1,
            unit_configs,
            notes: a.notes || "",
            is_selected: a.is_selected !== false,
            payment_type: (a as any).payment_type === "atmos" ? "atmos" as const : "hospedagem" as const,
            _catalog_configs: catalogConfigs,
            _commission_percent: commPct,
          };
        });
        setProposalAccommodations(loadedAccs);
      } else {
        setProposalAccommodations([]);
      }
      setIsDirty(false);
    })();
  }, [open, proposalId, initialProspectId]);

  useEffect(() => {
    if (open && !proposalId) initializeGrid();
  }, [numDays, categories, open, proposalId, initializeGrid]);

  // Enrich grid items with missing costs after catalog data loads (for existing proposals)
  // Use a separate ref to track if we already enriched once after loading from DB
  const enrichedOnceRef = useRef(false);
  useEffect(() => {
    if (!open) { enrichedOnceRef.current = false; return; }
    // For existing proposals, the saved data is truth — never enrich from catalog
    if (proposalId) { enrichedOnceRef.current = true; return; }
    enrichedOnceRef.current = true;
  }, [open, proposalId]);

  // When numPeople changes, update qty AND recalculate "valor total" items
  useEffect(() => {
    if (numPeople === prevNumPeople) return;
    let limitWarning = false;
    setGrid((g) =>
      g.map((cell) => {
        const product = cell.catalog_item_id ? catalogItems.find((c: any) => c.id === cell.catalog_item_id) : null;
        const general = cell.day_number === GENERAL_DAY;
        // Cachoeira dividida por tarifa (§5.14 1.2): a quantidade segue a composição, não o grupo todo.
        if (product && cell.category === "Cachoeira/Ingressos" && compositionFilled(groupComposition)
          && ((product.variables?.variations || []) as any[]).some((v: any) => v.id === cell.variation_id && v.audience)) return cell;
        // Quantidade segue "Como cobrar": por grupo e por dia não mudam com o grupo; item geral livre fica como está.
        if (product && cell.category !== "Guia ATMOS" && !(isTotalCostResolver(cell) && isLegacyGroupSplit(cell) && !general)) {
          return { ...cell, qty: chargeQty(pricingTypeOf(product), numPeople, numDays, general) };
        }
        if (!product && general) return cell;
        const skipQtySync = cell.category === "Guia ATMOS";
        const updated = skipQtySync ? { ...cell } : { ...cell, qty: numPeople };

        if (cell.catalog_item_id) {
          if (isTotalCostResolver(cell) && numPeople > 0) {
            // Check limits
            const product = catalogItems.find((c: any) => c.id === cell.catalog_item_id);
            if (product) {
              const vars = (product.variables || {}) as Record<string, unknown>;
              const limite = Number(vars.limitPeople) || Number(vars.limitePessoas) || Number(vars.maxPessoas) || 0;
              if (limite > 0 && numPeople > limite) limitWarning = true;
            }

            updated.qty = numPeople;
            const resized = resizeFixedPrice(cell.value, cell.cost, cell.qty, numPeople);
            updated.value = resized.value;
            updated.cost = resized.cost;
          }
        }

        // Recalculate guide prices based on new group size
        if (cell.category === "Guia ATMOS" && cell.catalog_item_id) {
          // §5.14 2.3: grupo dividido entre guias — cada linha mantém a própria quantidade (alerta se a soma não bater).
          if (g.filter(c => c.day_number === cell.day_number && c.category === "Guia ATMOS" && c.catalog_item_id).length > 1) return updated;
          updated.qty = numPeople;
          const cellKey = `${cell.day_number}_${cell.item_index}`;
          const isManualByRef = manualValueKeysRef.current.has(cellKey);
          const waterfallId = getWaterfallForDay(cell.day_number);
          
          let isManualInline = false;
          if (waterfallId && prevNumPeople > 0) {
            const waterfallProductPrev = catalogItems.find((c: any) => c.id === waterfallId);
            const vtPrev = dayVehicleType[cell.day_number] || "carroTurista";
            const prevExpectedSale = getGuideSalePrice(waterfallProductPrev, vtPrev, prevNumPeople);
            if (prevExpectedSale > 0 && Math.abs((cell.value || 0) - prevExpectedSale) > 0.01) {
              isManualInline = true;
            }
          }

          const isManualGuide = isManualByRef || isManualInline;
          if (waterfallId) {
            const waterfallProduct = catalogItems.find((c: any) => c.id === waterfallId);
            const vt = dayVehicleType[cell.day_number] || "carroTurista";
            
            if (!isManualGuide) {
              const salePrice = getGuideSalePrice(waterfallProduct, vt, numPeople);
              if (salePrice > 0) updated.value = salePrice;
            }
            const gwp = gwpMap.get(`${cell.catalog_item_id}__${waterfallId}`);
            if (gwp) {
              const guideCost = getGuidePrice(gwp, vt, numPeople);
              if (guideCost > 0) updated.cost = guideCost;
            }
          }
        }
        return updated;
      })
    );
    if (limitWarning) {
      toast({ title: "Atenção", description: `O número de pessoas no grupo (${numPeople}) excede o limite permitido de algum produto.`, variant: "destructive" });
    }
    // Check accommodation mismatch
    if (proposalAccommodations.length > 0) {
      const accPeople = proposalAccommodations
        .filter(a => a.is_selected)
        .reduce((s, a) => s + a.unit_configs.reduce((us, u) =>
          us + u.rooms.filter(r => r.available).reduce((rs, r) => rs + r.units * r.capacity, 0), 0), 0);
      if (accPeople > 0 && accPeople !== numPeople) {
        toast({
          title: "⚠️ Hospedagem desatualizada",
          description: `A hospedagem está configurada para ${accPeople} pessoas, mas a proposta agora tem ${numPeople}. Reconfigure os quartos.`,
          variant: "destructive",
        });
      }
    }
    setPrevNumPeople(numPeople);
  }, [numPeople, catalogItems]);

  // Itens gerais cobrados por dia ou por pessoa/dia acompanham o nº de dias.
  useEffect(() => {
    setGrid((g) => {
      let changed = false;
      const next = g.map((cell) => {
        if (cell.day_number !== GENERAL_DAY || !cell.catalog_item_id) return cell;
        const product = catalogItems.find((c: any) => c.id === cell.catalog_item_id);
        const pt = pricingTypeOf(product);
        if (!product || (pt !== "por_dia" && pt !== "por_pessoa_dia")) return cell;
        const qty = chargeQty(pt, numPeople, numDays, true);
        if (qty === cell.qty) return cell;
        changed = true;
        return { ...cell, qty };
      });
      return changed ? next : g;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- só quando muda o nº de dias
  }, [numDays]);

  // ─── Cell operations ──────────────────────────────────────────────
  const updateCell = (dayNum: number, cat: string, itemIdx: number, patch: Partial<DayItem>, isUserEdit = false) => {
    setIsDirty(true);
    // Track manual value edits — only when the user actually types a value
    if (isUserEdit && 'value' in patch) {
      manualValueKeysRef.current.add(`${dayNum}_${itemIdx}`);
    }
    setGrid((g) =>
      g.map((cell) => {
        if (cell.day_number !== dayNum || cell.category !== cat || cell.item_index !== itemIdx) return cell;
        const updated = { ...cell, ...patch };

        // When user manually changes qty on a legacy "total" priced item (valor dividido pelo grupo), recalculate value & cost per new qty
        if (isUserEdit && 'qty' in patch && cell.catalog_item_id && isTotalCostResolver(cell) && isLegacyGroupSplit(cell) && cell.day_number !== GENERAL_DAY) {
          Object.assign(updated, resizeFixedPrice(cell.value, cell.cost, cell.qty, updated.qty));

          // If the user changed the qty of a total-priced item, they are essentially changing the group size
          if (updated.qty !== numPeople) {
            setTimeout(() => setNumPeople(updated.qty), 0);
          }
        }
        // Validação cai se mudar custo, produto, variação ou fornecedor (o servidor garante o mesmo).
        const identityChanged = (["cost", "catalog_item_id", "variation_id", "supplier_id"] as const)
          .some(k => k in patch && (k === "cost" ? Math.abs((Number(updated.cost) || 0) - (Number(cell.cost) || 0)) > 1e-9 : (updated[k] ?? null) !== (cell[k] ?? null)));
        if (identityChanged && !("validation_change" in patch)) {
          updated.validated_at = null;
          updated.validation_change = undefined;
        }
        return updated;
      })
    );
  };

  const addCellItem = (dayNum: number, cat: string, blockLastIndex?: number) => {
    setIsDirty(true);
    setGrid((prev) => {
      const dayItems = prev.filter(c => c.day_number === dayNum);
      const maxIdx = dayItems.length > 0 ? Math.max(...dayItems.map(e => e.item_index)) : -1;

      if (blockLastIndex !== undefined) {
        // Insert right after the block's last item — shift everything after it
        const shifted = prev.map(c => {
          if (c.day_number === dayNum && c.item_index > blockLastIndex) {
            return { ...c, item_index: c.item_index + 1 };
          }
          return c;
        });
        return [...shifted, newDayItem(dayNum, cat, blockLastIndex + 1, numPeople)];
      } else {
        // Append at the end of the day (new block)
        return [...prev, newDayItem(dayNum, cat, maxIdx + 1, numPeople)];
      }
    });
  };

  const removeCellItem = (dayNum: number, cat: string, itemIdx: number) => {
    setIsDirty(true);
    setGrid((g) => g.filter((c) => !(c.day_number === dayNum && c.category === cat && c.item_index === itemIdx)));
  };

  const reorderItems = (dayNum: number, oldIndex: number, newIndex: number) => {
    setGrid((g) => {
      const dayItems = g.filter((c) => c.day_number === dayNum).sort((a, b) => a.item_index - b.item_index);
      const otherItems = g.filter((c) => c.day_number !== dayNum);
      const reordered = arrayMove(dayItems, oldIndex, newIndex);
      reordered.forEach((item, i) => { item.item_index = i; });
      return [...otherItems, ...reordered];
    });
  };

  const handleImportWishlistItem = (item: any) => {
    const catalogMatch = catalogItems.find(p => 
      p.name.toLowerCase().trim() === item.name.toLowerCase().trim()
    );

    if (catalogMatch) {
      // Special handling for accommodations
      if (item.type === "accommodation" || catalogMatch.type === "accommodation") {
        const vars = (catalogMatch.variables || {}) as Record<string, any>;
        const roomConfigs = normalizeRoomConfigs(vars.room_modalities);
        const commPct = Number(vars.comissao) || 0;

        const newAcc: ProposalAccommodation = {
          product_id: catalogMatch.id,
          product_name: catalogMatch.name,
          checkin_date: startDate || "",
          checkout_date: "",
          num_nights: 1,
          unit_configs: [],
          notes: `Importado da Wishlist: ${item.details || ""}`,
          is_selected: true,
          payment_type: "hospedagem",
          _catalog_configs: roomConfigs,
          _commission_percent: commPct,
        };

        setProposalAccommodations(prev => [...prev, newAcc]);
        toast({
          title: "Hospedagem Importada",
          description: `${item.name} foi adicionada à seção de Hospedagens.`,
        });
        return;
      }

      const typeMap: Record<string, string> = {
        waterfall: "Cachoeira/Ingressos",
        experience: "Experiências",
        service: "Serviços",
      };
      const cat = typeMap[item.type] || "Serviços";
      
      const dayNum = 1;
      setGrid(prev => {
        const dayItems = prev.filter(c => c.day_number === dayNum);
        const maxIdx = dayItems.length > 0 ? Math.max(...dayItems.map(e => e.item_index)) : -1;
        const newItem = newDayItem(dayNum, cat, maxIdx + 1, numPeople);
        
        newItem.catalog_item_id = catalogMatch.id;
        newItem.item_name = catalogMatch.name;
        
        // Smart Variation Matching
        let matchedVariation = null;
        if (item.details) {
          const variations = (catalogMatch.variables?.variations || []) as any[];
          matchedVariation = variations.find(v => 
            item.details.toLowerCase().includes(v.name.toLowerCase()) ||
            v.name.toLowerCase().includes(item.details.toLowerCase())
          );
        }

        if (matchedVariation) {
          newItem.variation_id = matchedVariation.id;
          newItem.value = Number(matchedVariation.unit_price) || 0;
          newItem.cost = Number(matchedVariation.cost_price) || 0;
          newItem.item_name = `${catalogMatch.name} (${matchedVariation.name})`;
        } else {
          newItem.value = Number(catalogMatch.unit_price) || 0;
          newItem.cost = Number(catalogMatch.cost_price) || 0;
        }
        
        return [...prev, newItem];
      });
      
      toast({
        title: "Item Importado",
        description: `${item.name} foi adicionado ao Dia 1.`,
      });
    } else {
      toast({
        title: "Produto não encontrado",
        description: `Não encontramos "${item.name}" no catálogo para importação automática.`,
        variant: "destructive"
      });
    }
  };

  const applyItemToDays = (cell: DayItem, targetDays: number[]) => {
    setGrid((g) => {
      let updated = [...g];
      for (const d of targetDays) {
        if (d === cell.day_number) continue;
        const dayItems = updated.filter((c) => c.day_number === d);
        const maxIdx = dayItems.length > 0 ? Math.max(...dayItems.map((e) => e.item_index)) : -1;
        updated.push({
          ...cell,
          day_number: d,
          day_label: `Dia ${d}`,
          item_index: maxIdx + 1,
        });
      }
      return updated;
    });
  };

  const isAudiovisual = (cell: { catalog_item_id: string | null }) => !!cell.catalog_item_id && catalogItems.find((c: any) => c.id === cell.catalog_item_id)?.category === "drone";
  const selectVariation = (dayNum: number, cat: string, itemIdx: number, vId: string) => {
    const current = grid.find(c => c.day_number === dayNum && c.category === cat && c.item_index === itemIdx);
    if (!current?.catalog_item_id) return;
    const product = catalogItems.find(c => c.id === current.catalog_item_id);
    if (!product) return;
    const variations = (product.variables?.variations || []) as any[];
    const v = variations.find(x => x.id === vId);
    if (!v) return;

    const cleanName = v.name.split(" - R$")[0];
    updateCell(dayNum, cat, itemIdx, {
      variation_id: vId,
      item_name: cleanName,
      value: Number(v.unit_price) || 0,
      cost: Number(v.cost_price) || 0,
      qty: chargeQty(pricingTypeOf(product), numPeople, numDays, dayNum === GENERAL_DAY),
      supplier_id: v.supplier_id || product.supplier_id
    });
  };

  const selectCatalogItem = (dayNum: number, cat: string, itemIdx: number, catalogId: string) => {
    const vt = dayVehicleType[dayNum] || "carroTurista";
    const currentItem = grid.find((c) => c.day_number === dayNum && c.category === cat && c.item_index === itemIdx);
    const itemQty = currentItem?.qty || numPeople;

    if (cat === "Guia ATMOS") {
      const guide = guides.find((g: any) => g.id === catalogId);
      if (!guide) return;
      const waterfallId = getWaterfallForDay(dayNum);
      let salePrice = Number(guide.daily_rate) || 0;
      let guideCost = salePrice;
      if (waterfallId) {
        const waterfallProduct = catalogItems.find((c: any) => c.id === waterfallId);
        salePrice = getGuideSalePrice(waterfallProduct, vt, itemQty) || salePrice;
        const gwp = gwpMap.get(`${catalogId}__${waterfallId}`);
        if (gwp) {
          guideCost = getGuidePrice(gwp, vt, itemQty);
        }
      }
      // Decisão #30: a linha do guia leva o fornecedor ligado ao guia (conta a pagar nasce com fornecedor).
      updateCell(dayNum, cat, itemIdx, { catalog_item_id: catalogId, item_name: guide.name, value: salePrice, cost: guideCost, supplier_id: guide.supplier_id ?? null });
      return;
    }

    if (cat === "Cachoeira/Ingressos") {
      const item = catalogItems.find((c: any) => c.id === catalogId);
      if (!item) return;
      // §5.14 1.2: com composição do grupo e variações marcadas ("Tarifa para"), uma linha por tarifa.
      const parts = splitByAudience(groupComposition, numPeople, (item.variables?.variations || []) as any[]);
      if (parts.length > 0) {
        const lineFor = (part: typeof parts[number]): Partial<DayItem> => ({
          catalog_item_id: catalogId, item_name: item.name, variation_id: part.variation?.id ?? null,
          value: Number(part.variation?.unit_price ?? item.unit_price) || 0, cost: Number(part.variation?.cost_price ?? item.unit_price) || 0,
          qty: part.qty, show_to_client: item.is_active !== false, supplier_id: part.variation?.supplier_id || item.supplier_id,
        });
        updateCell(dayNum, cat, itemIdx, lineFor(parts[0]));
        if (parts.length > 1) {
          setGrid((prev) => [
            ...prev.map(c => (c.day_number === dayNum && c.item_index > itemIdx ? { ...c, item_index: c.item_index + parts.length - 1 } : c)),
            ...parts.slice(1).map((part, i) => ({ ...newDayItem(dayNum, cat, itemIdx + 1 + i, part.qty), ...lineFor(part) } as DayItem)),
          ]);
        }
      } else {
        updateCell(dayNum, cat, itemIdx, { catalog_item_id: catalogId, item_name: item.name, value: Number(item.unit_price), cost: Number(item.unit_price), show_to_client: item.is_active !== false });
      }
      // Recalculate guide prices for this day
      const guiaItems = grid.filter((c) => c.day_number === dayNum && c.category === "Guia ATMOS");
      guiaItems.forEach((gi) => {
        const salePrice = getGuideSalePrice(item, vt, gi.qty) || gi.value;
        if (gi.catalog_item_id) {
          const gwp = gwpMap.get(`${gi.catalog_item_id}__${catalogId}`);
          const guideCost = gwp ? getGuidePrice(gwp, vt, gi.qty) : gi.cost;
          updateCell(dayNum, "Guia ATMOS", gi.item_index, { value: salePrice, cost: guideCost });
        } else {
          updateCell(dayNum, "Guia ATMOS", gi.item_index, { value: salePrice });
        }
      });
      return;
    }

    const item = catalogItems.find((c: any) => c.id === catalogId);
    if (item) {
      // Handle variations if present
      const variations = (item.variables?.variations || []) as any[];
      // Linha no padrão da §5.14 2.1: preço e custo unitários do cadastro; quantidade pelo "Como cobrar".
      const general = dayNum === GENERAL_DAY;
      const lineDefaults = {
        qty: chargeQty(pricingTypeOf(item), numPeople, numDays, general),
        show_to_client: item.is_active !== false,
        ...(general ? { account_id: defaultAccountFor(item) } : {}),
      };
      if (variations.length > 0) {
        const v = variations.find(x => !belowMinGroup(x, numPeople));
        if (!v) {
          toast({ title: "Ação bloqueada", description: `${item.name} só é vendido para grupos a partir de ${Math.min(...variations.map(x => Number(x.minGroup)))} pessoas.`, variant: "destructive" });
          return;
        }
        const cleanName = v.name.split(" - R$")[0];
        updateCell(dayNum, cat, itemIdx, {
          catalog_item_id: catalogId,
          variation_id: v.id,
          item_name: cleanName,
          value: Number(v.unit_price) || 0,
          cost: Number(v.cost_price) || 0,
          comissao: Number(item.variables?.comissao) || 0,
          supplier_id: v.supplier_id || item.supplier_id,
          ...lineDefaults,
        });
        return;
      }

      const vars = (item.variables || {}) as Record<string, unknown>;
      const limite = Number(vars.limitPeople) || Number(vars.limitePessoas) || Number(vars.maxPessoas) || 0;
      if (limite > 0 && numPeople > limite) {
        toast({ title: "Ação bloqueada", description: `Número de pessoas no grupo (${numPeople}) excede o limite permitido (${limite}).`, variant: "destructive" });
        return;
      }

      const comissao = Number(vars.comissao) || 0;
      updateCell(dayNum, cat, itemIdx, {
        catalog_item_id: catalogId, item_name: item.name, variation_id: null,
        value: Number(item.unit_price) || 0, cost: Number(item.cost_price) || 0, comissao,
        supplier_id: item.supplier_id || null, ...lineDefaults,
      });
    }
  };

  const handleVehicleTypeChange = (dayNum: number, vt: string) => {
    setDayVehicleType((prev) => ({ ...prev, [dayNum]: vt }));
    const waterfallId = getWaterfallForDay(dayNum);
    if (waterfallId) {
      const waterfallProduct = catalogItems.find((c: any) => c.id === waterfallId);
      setGrid((g) =>
        g.map((cell) => {
          if (cell.day_number === dayNum && cell.category === "Guia ATMOS" && cell.catalog_item_id) {
            const salePrice = getGuideSalePrice(waterfallProduct, vt, cell.qty) || cell.value;
            const gwp = gwpMap.get(`${cell.catalog_item_id}__${waterfallId}`);
            const guideCost = gwp ? getGuidePrice(gwp, vt, cell.qty) : cell.cost;
            return { ...cell, value: salePrice, cost: guideCost };
          }
          return cell;
        })
      );
    }
  };

  const addCategory = () => {
    if (!newCategory.trim() || categories.includes(newCategory.trim())) return;
    setCategories([...categories, newCategory.trim()]);
    setNewCategory("");
  };

  const removeCategory = (cat: string) => {
    setCategories(categories.filter((c) => c !== cat));
    setGrid((g) => g.filter((cell) => cell.category !== cat));
  };

  // Decisão #44: o roteiro pronto vem do catálogo (produto do tipo roteiro), com os dias e os itens dele.
  const readyItineraries = useMemo(() => (catalogItems as any[]).filter((c: any) => c.type === "itinerary"), [catalogItems]);
  const applyReadyItinerary = (itineraryId: string) => {
    const itin = readyItineraries.find((it: any) => it.id === itineraryId);
    if (!itin) return;
    const vars = (itin.variables || {}) as any;
    const days: any[] = Array.isArray(vars.days) ? vars.days : [];
    const duration = Math.max(1, days.length || Number(vars.duration) || 1);
    setItineraryType("pronto");
    setSelectedItineraryId(itineraryId);
    setNumDays(duration);
    if (!title.trim()) setTitle(itin.name);
    // Com início definido, o fim acompanha a duração do roteiro (§5.14 1.1).
    if (startDate && isValid(parse(startDate, "yyyy-MM-dd", new Date()))) {
      setEndDate(format(addDays(parse(startDate, "yyyy-MM-dd", new Date()), duration - 1), "yyyy-MM-dd"));
    }
    const categoryFor: Record<string, string> = { waterfall: "Cachoeira/Ingressos", experience: "Experiências", service: "Serviços" };
    const newGrid: DayItem[] = [];
    days.forEach((day: any, i: number) => {
      const d = Number(day?.day ?? day?.dayNumber) || i + 1;
      // A posição do item é única no dia (não por categoria): o servidor recusa duas linhas na mesma posição.
      let position = -1;
      const next = (_cat: string) => { position += 1; return position; };
      let hasWaterfall = false;
      (Array.isArray(day?.items) ? day.items : []).forEach((it: any) => {
        const pid = it?.catalog_item_id || it?.product_id;
        const item = (catalogItems as any[]).find((c: any) => c.id === pid);
        if (!item) return;
        const cat = categoryFor[item.type];
        if (!cat) return; // hospedagem fica no bloco "Hospedagens do Roteiro" (§5.14 3.1)
        if (cat === "Cachoeira/Ingressos") {
          hasWaterfall = true;
          const parts = splitByAudience(groupComposition, numPeople, (item.variables?.variations || []) as any[]);
          const list = parts.length > 0 ? parts : [{ variation: null as any, qty: numPeople }];
          list.forEach((part: any) => newGrid.push({
            ...newDayItem(d, cat, next(cat), part.qty), catalog_item_id: item.id, item_name: item.name,
            variation_id: part.variation?.id ?? null,
            value: Number(part.variation?.unit_price ?? item.unit_price) || 0, cost: Number(part.variation?.cost_price ?? item.unit_price) || 0,
            show_to_client: item.is_active !== false, supplier_id: part.variation?.supplier_id || item.supplier_id || null,
          } as DayItem));
          return;
        }
        const variations = (item.variables?.variations || []) as any[];
        const v = variations.find((x: any) => x.id === it?.variation_id) ?? (variations.length > 0 ? variations[0] : null);
        newGrid.push({
          ...newDayItem(d, cat, next(cat), numPeople),
          catalog_item_id: item.id, variation_id: v?.id ?? null,
          item_name: v ? String(v.name).split(" - R$")[0] : item.name,
          value: Number(v ? v.unit_price : item.unit_price) || 0, cost: Number(v ? v.cost_price : item.cost_price) || 0,
          comissao: Number(item.variables?.comissao) || 0, supplier_id: v?.supplier_id || item.supplier_id || null,
          qty: chargeQty(pricingTypeOf(item), numPeople, duration, false), show_to_client: item.is_active !== false,
        } as DayItem);
      });
      // Dia com cachoeira ganha a linha do guia, para escolher na proposta.
      if (hasWaterfall) newGrid.push({ ...newDayItem(d, "Guia ATMOS", next("Guia ATMOS"), numPeople) });
    });
    setGrid(newGrid);
    setIsDirty(true);
  };

  // Abre a proposta nova já com o roteiro pronto escolhido no catálogo.
  const appliedItineraryRef = useRef<string | null>(null);
  useEffect(() => {
    if (!open) { appliedItineraryRef.current = null; return; }
    if (proposalId || !initialItineraryId || appliedItineraryRef.current === initialItineraryId) return;
    if (!readyItineraries.some((it: any) => it.id === initialItineraryId)) return;
    appliedItineraryRef.current = initialItineraryId;
    applyReadyItinerary(initialItineraryId);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, proposalId, initialItineraryId, readyItineraries]);

  const dayTotals = useMemo(() => {
    const totals: Record<number, number> = {};
    for (let d = 1; d <= numDays; d++) {
      totals[d] = grid.filter((c) => c.day_number === d).reduce((s, c) => moneySum(s, lineTotal(c.value, c.qty)), 0);
    }
    return totals;
  }, [grid, numDays]);

  const catTotals = useMemo(() => {
    const totals: Record<string, number> = {};
    categories.forEach((cat) => {
      totals[cat] = grid.filter((c) => c.category === cat).reduce((s, c) => moneySum(s, lineTotal(c.value, c.qty)), 0);
    });
    return totals;
  }, [grid, categories]);

  const subtotal = useMemo(() => grid.reduce((s, c) => {
    return moneySum(s, lineTotal(c.value, c.qty));
  }, 0), [grid]);
  const numPaying = Math.max(numPeople - numCourtesies, 0);

  // Atmos revenue on FULL group
  const atmosRevenue = moneyProduct(atmosService.price_per_person_day, numPeople, numDays);

  // Accommodation totals + variants
  const accTotals = useMemo(() => calcAccommodationTotals(proposalAccommodations), [proposalAccommodations]);
  const accVariants = useMemo(() => getAccommodationVariants(proposalAccommodations), [proposalAccommodations]);

  const calcVersion: CalculationVersion = storedCalc?.locked ? storedCalc.version : CALC_V2;
  const pricing = (() => {
    try {
      return { data: proposalPriceTotals({ subtotal, serviceRevenue: atmosRevenue,
        accommodationRevenue: accTotals.atmosRevenue, discountPercent, discountFixed, taxPercent }, calcVersion), error: "" };
    } catch (error) {
      return { data: null, error: error instanceof Error ? error.message : "Revise os valores da proposta." };
    }
  })();
  const discountValue = pricing.data?.discountValue ?? 0;
  const afterDiscount = pricing.data?.afterDiscount ?? 0;
  const groupTotalPreTax = pricing.data?.base ?? 0;

  // Base per person WITHOUT accommodation (for variant calculation)
  const basePerPerson = numPaying > 0 ? (afterDiscount + atmosRevenue) / numPaying : 0;

  const isTotalCostResolver = useCallback((item: DayItem) => {
    if (!item.catalog_item_id) return false;
    const product = catalogItems.find((c: any) => c.id === item.catalog_item_id);
    if (!product) return false;
    const vars = (product.variables || {}) as Record<string, unknown>;
    const isTransferOrDrone = product.category === "transfer" || product.category === "drone";
    const pricingType = (vars.pricingType as string) || (isTransferOrDrone ? "total" : "");
    return pricingType === "total";
  }, [catalogItems]);

  // Preserve the full group amount; courtesies only change its distribution.
  const allocation = numPaying > 0 && Number.isInteger(numPeople) && Number.isInteger(numCourtesies) && numCourtesies >= 0
    ? splitGroupTotal(groupTotalPreTax, numPeople, numCourtesies)
    : null;
  const nfBase = allocation?.total ?? money(groupTotalPreTax);

  // Use the same cent-rounded amount for preview, persisted total and rateio.
  const totalCharged = pricing.data?.total ?? 0;
  const taxValue = pricing.data?.taxValue ?? 0;

  // For backward compat: total saved to DB = NF value
  const total = totalCharged;
  const totalWithAtmosFull = groupTotalPreTax; // for UI category breakdown
  const pricePerPerson = allocation ? totalCharged / allocation.paying : 0;

  const atmosInternalCosts = moneySum(...atmosService.internal_costs.map(c => c.amount));

  // ─── Unified profit analysis ──────────────────────────────────────
  type ItemProfit = { cell: DayItem; revenue: number; cost: number; commission: number; profit: number };

  const profitAnalysis = useMemo(() => {
    let totalItemRevenue = 0;
    let totalItemCost = 0;
    let totalCommission = 0;
    const perItem: ItemProfit[] = [];

    for (const cell of grid) {
      // v1 skipped day items in "Hospedagens" (their sale still entered the total); v2 counts every line.
      if (calcVersion === CALC_V1 && cell.category === "Hospedagens") continue;
      const effCost = getEffectiveCost(cell);
      const rev = lineTotal(cell.value, cell.qty);
      const cost = lineTotal(effCost, cell.qty);
      const comm = supplierCommission(cost, cell.comissao);
      const profit = moneySum(rev, -cost, comm);

      totalItemRevenue = moneySum(totalItemRevenue, rev);
      totalItemCost = moneySum(totalItemCost, cost);
      totalCommission = moneySum(totalCommission, comm);

      perItem.push({ cell, revenue: rev, cost, commission: comm, profit });
    }

    return { totalItemRevenue, totalItemCost, totalCommission, perItem };
  }, [grid, getEffectiveCost, calcVersion]);

  const totalCosts = moneySum(...costItems.map(c => c.amount));
  // DRE interno da proposta. v2 (§5.14 item 6): receita bruta − desconto = líquida − custos − taxas
  // + comissões de fornecedores = lucro antes da comissão − comissão do vendedor = lucro ATMOS (% da líquida).
  const grossRevenue = pricing.data?.grossRevenue ?? 0;
  const netRevenue = pricing.data?.netRevenue ?? 0;
  const dreCosts = moneySum(profitAnalysis.totalItemCost, accTotals.atmosCost, atmosInternalCosts, totalCosts);
  // Taxas por parcela (§5.14 7.1, decisão #11): ATMOS ou "a definir" → custo; cliente → acréscimo fora do total.
  // Só na regra v2; propostas travadas na v1 ficam como foram calculadas.
  const feeInfo = proposalPaymentFees(totalCharged, calcVersion === CALC_V2 ? paymentTerms : [], paymentMethods);
  const paymentFees = feeInfo.atmosFees;
  const supplierCommissions = moneySum(profitAnalysis.totalCommission, accTotals.atmosCommission, accTotals.hospedagemCommission);
  const directLodgingRevenue = moneySum(accTotals.totalRevenue, -accTotals.atmosRevenue);
  const v2Result = proposalResultV2({ netRevenue, costs: dreCosts, paymentFees, supplierCommissions, sellerCommissionPercent: partnerCommission });
  const v1CommissionValue = supplierCommission(totalCharged, partnerCommission);
  const v1Profit = operatingProfit(
    moneySum(profitAnalysis.totalItemRevenue, atmosRevenue, accTotals.atmosRevenue),
    moneySum(profitAnalysis.totalItemCost, accTotals.atmosCost),
    supplierCommissions,
    moneySum(atmosInternalCosts, totalCosts, v1CommissionValue, discountValue),
  );
  const isV2 = calcVersion === CALC_V2;
  const profitBeforeSeller = isV2 ? v2Result.profitBeforeSeller : moneySum(v1Profit, v1CommissionValue);
  const commissionValue = isV2 ? v2Result.sellerCommission : v1CommissionValue;
  const grossProfit = isV2 ? v2Result.profit : v1Profit;
  const totalRevenue = isV2 ? netRevenue : totalCharged;
  const margin = isV2 ? v2Result.marginPercent : (totalCharged > 0 ? (grossProfit / totalCharged) * 100 : 0);
  const minProfitPercent = proposalParams?.min_profit_percent != null ? Number(proposalParams.min_profit_percent) : null;
  const itemsCostAboveSale = profitAnalysis.perItem.filter(p => p.revenue > 0 && p.cost > p.revenue);
  // Proposta já enviada cujo total muda (regra nova ou edição): avisar antes de salvar.
  const sentTotalChanged = !!storedCalc && ["sent", "negotiating"].includes(storedCalc.status)
    && !pricing.error && money(storedCalc.total) !== totalCharged;
  const totalCostsWithTax = moneySum(totalCosts, taxValue);
  const atmosInsufficient = atmosRevenue < totalCostsWithTax && totalCostsWithTax > 0;

  // §5.14 1.3: item de valor zero não é "Cortesia" (que é só participante que não paga).
  const freeLabel = (c: { category?: string }) => (c.category === "Cachoeira/Ingressos" ? "Entrada gratuita" : "Gratuito");

  // §5.14 1.2: cachoeiras do roteiro sem tarifa marcada para grupos presentes na composição.
  const waterfallTariffGaps = useMemo(() => {
    const seen = new Set<string>();
    const gaps: { name: string; missing: ReturnType<typeof missingAudiences> }[] = [];
    for (const c of grid) {
      if (c.category !== "Cachoeira/Ingressos" || !c.catalog_item_id || seen.has(c.catalog_item_id)) continue;
      seen.add(c.catalog_item_id);
      const product = catalogItems.find((p: any) => p.id === c.catalog_item_id);
      const missing = missingAudiences(groupComposition, (product?.variables?.variations || []) as any[]).filter(a => a !== "adult");
      if (missing.length > 0) gaps.push({ name: product?.name || c.item_name, missing });
    }
    return gaps;
  }, [grid, catalogItems, groupComposition]);

  // ─── Validação de custo e linhas do orçamento (§5.14 itens 2.1 e 5) ──
  const isFilledLine = (c: DayItem) => !!(c.catalog_item_id || c.item_name?.trim() || c.value > 0);
  const isValidated = (c: DayItem) => c.validation_change === "new" || (!!c.validated_at && c.validation_change !== "clear");
  const filledLines = grid.filter(isFilledLine);
  const pendingValidation = filledLines.filter(c => !isValidated(c));
  // Decisão #67: a hospedagem selecionada também precisa ter o custo validado.
  const pendingLodging = pendingRooms(proposalAccommodations);
  const pendingCount = pendingValidation.length + pendingLodging.length;
  const pendingCost = () => moneySum(...pendingValidation.map(c => lineFigures(c).cost), ...pendingLodging.filter(r => !r.direct).map(r => r.cost));
  const toggleValidated = (c: DayItem, on: boolean) => updateCell(c.day_number, c.category, c.item_index,
    on ? { validation_change: "new" } : { validation_change: "clear", validated_at: null });
  // Preço/custo unitário do cadastro, para destacar quando a linha difere (guia fica de fora: tarifa própria).
  const catalogUnit = (c: DayItem): { sale: number; cost: number } | null => {
    if (!c.catalog_item_id || c.category === "Guia ATMOS") return null;
    const product = catalogItems.find((x: any) => x.id === c.catalog_item_id);
    if (!product) return null;
    const variation = c.variation_id ? ((product.variables?.variations || []) as any[]).find(v => v.id === c.variation_id) : null;
    let sale = Number(variation?.unit_price ?? product.unit_price) || 0;
    let cost = Number(variation?.cost_price ?? product.cost_price) || 0;
    if (product.type === "waterfall" && !cost) cost = sale;
    if (pricingTypeOf(product) === "total" && isLegacyGroupSplit(c) && c.day_number !== GENERAL_DAY) { sale /= c.qty; cost /= c.qty; }
    return { sale, cost };
  };
  const differs = (a: number, b: number) => b > 0 && Math.abs(a - b) > 0.005;
  const lineFigures = (c: DayItem) => {
    const unitCost = getEffectiveCost(c);
    const revenue = lineTotal(c.value, c.qty);
    const cost = lineTotal(unitCost, c.qty);
    const profit = moneySum(revenue, -cost);
    return { unitCost, revenue, cost, profit, pct: revenue > 0 ? (profit / revenue) * 100 : null };
  };
  const supplierIssuesInvoice = (c: DayItem): boolean | null => {
    const product = c.catalog_item_id ? catalogItems.find((x: any) => x.id === c.catalog_item_id) : null;
    const supplierId = c.supplier_id || product?.supplier_id || null;
    if (!supplierId) return null;
    const supplier = costSuppliers.find(x => x.id === supplierId);
    return supplier?.issues_invoice ?? null;
  };
  const servicePerDay = moneyProduct(atmosService.price_per_person_day, numPeople);
  // Regras de cadastro (decisão #31): preço sob consulta sem valor e opção abaixo do grupo mínimo.
  const lineProduct = (c: DayItem) => (c.catalog_item_id && c.category !== "Guia ATMOS" ? catalogItems.find((x: any) => x.id === c.catalog_item_id) : null);
  const lineVariation = (c: DayItem) => {
    const product = lineProduct(c);
    return c.variation_id && product ? ((product.variables?.variations || []) as any[]).find(v => v.id === c.variation_id) ?? null : null;
  };
  const priceOnRequestLines = filledLines.filter(c => lineProduct(c)?.variables?.priceOnRequest === "sim" && !(c.value > 0));
  const minGroupLines = filledLines.filter(c => belowMinGroup(lineVariation(c), numPeople));
  // Regra 25 (decisão #51): item que usa produto ou opção com o cadastro "A verificar".
  const toVerifyLines = filledLines.filter(c => {
    const product = lineProduct(c);
    if (!product) return false;
    const variation = lineVariation(c);
    return productStatus(product) === "to_verify" || (!!variation && variationStatus(variation) === "to_verify");
  });
  const approvingWithPending = !contentLocked && (pendingCount > 0 || priceOnRequestLines.length > 0) && (
    (status === "approved" && loadedLifecycle?.status !== "approved")
    || (!!contractStatus && ["sent", "signed"].includes(contractStatus) && contractStatus !== loadedLifecycle?.contract));

  // ─── Save ─────────────────────────────────────────────────────────
  // Status, contrato e pagamento: gravação direta, como na edição em massa da lista.
  const saveLifecycle = async (id: string) => {
    const lifecycle = { status, contract_status: contractStatus || null, payment_status: paymentStatus || null };
    const before = loadedLifecycle ?? { status: "draft", contract: null, payment: null };
    if (lifecycle.status === before.status && lifecycle.contract_status === before.contract && lifecycle.payment_status === before.payment) return;
    const { error } = await db.from("proposals").update(lifecycle).eq("id", id);
    if (error) throw new Error(contentLocked ? proposalLockMessage(error.message) : `Proposta salva, mas o status/contrato/pagamento não foi gravado: ${error.message}`);
  };
  const saveMutation = useMutation({
    mutationFn: async () => {
      if (contentLocked && proposalId) {
        await saveLifecycle(proposalId);
        return { savedProposalId: proposalId, newlySigned: false };
      }
      if (proposalId && identityLoadedFor !== proposalId) throw new Error("Os itens da proposta ainda não carregaram. Recarregue antes de salvar.");
      if (pricing.error) throw new Error(pricing.error);
      if (minGroupLines.length > 0) {
        throw new Error(`Troque ou tire antes de salvar: ${minGroupLines.map(c => `${itemPlace(c)}, ${lineVariation(c)?.name} (a partir de ${lineVariation(c)?.minGroup} pessoas)`).join("; ")}.`);
      }
      splitGroupTotal(nfBase, numPeople, numCourtesies);
      // Generate slug from title
      const slugify = (s: string) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60);
      const baseSlug = slugify(title);
      const mainGuideId = grid.find(c => c.category === "Guia ATMOS" && c.catalog_item_id)?.catalog_item_id || null;

      // finance-api (decisão #9): status, contrato e pagamento não entram no proposal.save;
      // subtotal e total são calculados pelo servidor.
      const payload: Record<string, unknown> = {
        title, segment,
        prospect_id: prospectId || null,
        seller_id: sellerId || null,
        guide_id: mainGuideId,
        discount_percent: discountPercent, discount_fixed: discountFixed,
        tax_percent: taxPercent,
        notes: notes || null, valid_until: validUntil || null,
        num_people: numPeople, num_days: numDays, group_composition: compositionPayload(groupComposition),
        start_date: startDate || null,
        end_date: endDate || null,
        language,
        atmos_service: {
          price_per_person_day: unitAmount(atmosService.price_per_person_day),
          description: atmosService.description ?? "",
          num_courtesies: numCourtesies,
          seller_commission_percent: percentAmount(partnerCommission),
          internal_costs: atmosService.internal_costs.map(c => ({
            description: c.description, amount: money(c.amount), days: c.days, unit_amount: unitAmount(c.unit_amount),
          })),
        },
        // Preserve existing public links, including when renaming a proposal.
        // Sufixo aleatório (decisão #66): sem ele o convidado adivinha o endereço com valores pelo título da viagem.
        ...(!proposalId ? { slug: `${baseSlug || "proposta"}-${crypto.randomUUID().slice(0, 6)}` } : {}),
        payment_terms: paymentTerms.length > 0 ? { installments: paymentTerms } : null,
      };

      if (proposalAccommodations.some(a => a.is_selected && hasMissingCommission(a.unit_configs))) {
        throw new Error("Confirme a comissão de cada modalidade de hospedagem, inclusive quando for zero. O catálogo atual não comprova percentuais históricos.");
      }
      const itemsPayload = grid.filter(c => c.value > 0 || c.item_name?.trim()).map(c => ({
        ...(c.id ? { id: c.id } : {}),
        day_number: c.day_number, day_label: c.day_label, category: c.category,
        item_name: c.item_name || "", value: unitAmount(c.value), value_text: c.value_text || null,
        description: c.description || null, catalog_item_id: c.catalog_item_id || null,
        variation_id: c.variation_id || null, item_index: c.item_index,
        vehicle_type: dayVehicleType[c.day_number] || "carroTurista", quantity: c.qty,
        cost_price: unitAmount(getEffectiveCost(c)), commission_percent: percentAmount(c.comissao), supplier_id: c.supplier_id || null,
        show_to_client: c.show_to_client !== false, account_id: c.account_id || null,
        // Validação (decisão #10): "new" valida agora; null desmarca; omitido mantém se nada da identidade mudou.
        ...(c.validation_change === "new" ? { cost_validation: "new" } : c.validation_change === "clear" ? { cost_validation: null } : {}),
      }));
      const costsPayload = costItems.filter(c => c.amount > 0 || c.description).map(c => ({
        id: c.id || crypto.randomUUID(), description: c.description, amount: money(c.amount), account_id: c.account_id || null,
        supplier_id: c.supplier_id || null,
      }));
      const daysPayload = Array.from({ length: numDays }, (_, index) => ({ day_number: index + 1, description: dayDescriptions[index + 1] ?? "" }));
      const accommodationsPayload = proposalAccommodations.map(a => ({
        id: a.id ?? crypto.randomUUID(), product_id: a.product_id,
        checkin_date: a.checkin_date || null, checkout_date: a.checkout_date || null,
        num_nights: a.num_nights, notes: a.notes || "", is_selected: a.is_selected,
        payment_type: a.payment_type, rooms: roomsPayload(a.unit_configs),
        // Fornecedor do produto do catálogo (decisão #25): sem ele a assinatura abre "Fornecedor a verificar".
        // Sem produto conhecido, a chave não vai e o servidor mantém o que já estava gravado.
        ...(catalogItems.find((p: any) => p.id === a.product_id)?.supplier_id ? { supplier_id: catalogItems.find((p: any) => p.id === a.product_id).supplier_id } : {}),
      }));
      requestedPriceBreakdown(payload);
      const data = await financeApiCommand<{ id: string; version: number; legacy_commissions?: unknown }>("/proposals", {
        ...(proposalId ? { proposal_id: proposalId, expected_version: financeVersion } : {}),
        proposal: payload, items: itemsPayload, costs: costsPayload, days: daysPayload, accommodations: accommodationsPayload,
      });
      const savedProposalId = data?.id || proposalId;
      // Itinerário do dia (decisão #36): grava só os dias editados; linhas de item novo ficam sem ligação (item ainda sem id).
      if (savedProposalId && itineraryDirty) {
        const editedDays = Object.keys(itineraryLines).map(Number).filter(d => d >= 1 && d <= numDays);
        const rows = editedDays.flatMap(d => (itineraryLines[d] || [])
          .filter(l => l.text.trim())
          .map((l, position) => ({ proposal_id: savedProposalId, day_number: d, position, time_label: l.time.trim() || null, text: l.text.trim(), item_id: l.item_id })));
        const itErr = (r: { error: any }) => { if (r.error) throw new Error(`Proposta salva, mas o itinerário não foi gravado: ${r.error.message}`); };
        itErr(await db.from("proposal_itinerary_lines").delete().eq("proposal_id", savedProposalId));
        itErr(await db.from("proposal_itinerary_days").delete().eq("proposal_id", savedProposalId));
        if (editedDays.length) itErr(await db.from("proposal_itinerary_days").insert(editedDays.map(d => ({ proposal_id: savedProposalId, day_number: d }))));
        if (rows.length) itErr(await db.from("proposal_itinerary_lines").insert(rows));
      }
      if (savedProposalId && dayDisplayDirty) {
        const rows = Object.entries(dayDisplay).map(([d, v]) => ({ proposal_id: savedProposalId, day_number: Number(d), title: v.title.trim() || null, highlights: v.highlights.split("\n").map(x => x.trim()).filter(Boolean).slice(0, 12) }))
          .filter(r => r.day_number <= numDays && (r.title || r.highlights.length))
          .map(r => ({ ...r, highlights: r.highlights.length ? r.highlights : null }));
        const { error: delErr } = await db.from("proposal_day_display").delete().eq("proposal_id", savedProposalId);
        const { error: insErr } = !delErr && rows.length ? await db.from("proposal_day_display").insert(rows) : { error: null };
        if (delErr || insErr) throw new Error(`Proposta salva, mas o título dos dias não foi gravado: ${(delErr || insErr).message}`);
      }
      if (savedProposalId && textsDirty) {
        const overrides = textDefaults
          .map(d => ({ key: d.key, text: (proposalTexts[d.key] ?? "").trim() }))
          .filter(x => x.text && x.text !== textDefaults.find(d => d.key === x.key)?.text);
        const { error: delErr } = await db.from("proposal_texts").delete().eq("proposal_id", savedProposalId);
        if (delErr) throw new Error(`Proposta salva, mas os textos não foram gravados: ${delErr.message}`);
        if (overrides.length) {
          const { error: insErr } = await db.from("proposal_texts").insert(overrides.map(o => ({ proposal_id: savedProposalId, ...o })));
          if (insErr) throw new Error(`Proposta salva, mas os textos não foram gravados: ${insErr.message}`);
        }
      }
      // Por último: marcar "Assinado" trava o conteúdo, inclusive o itinerário e os textos gravados acima.
      if (savedProposalId) await saveLifecycle(savedProposalId);
      if (data?.legacy_commissions) toast({ title: "Comissões históricas preservadas", description: "Recebíveis antigos sem vínculo de origem exigem conciliação manual. Nenhum foi apagado, recriado ou alterado." });
      // Contrato marcado como assinado agora → abre o resumo para o financeiro (§5.1, decisão #13).
      const newlySigned = contractStatus === "signed" && loadedLifecycle?.contract !== "signed";
      return { savedProposalId, newlySigned };
    },
    onSuccess: (result) => {
      // This editor closes after save. Reopening runs the database loader (open + proposalId),
      // so all generated child IDs are rehydrated; no second save uses the old in-memory IDs.
      setIsDirty(false);
      qc.invalidateQueries({ queryKey: ["admin-proposals", segment] });
      toast({ title: proposalId ? "Proposta atualizada" : "Proposta criada" });
      if (result?.newlySigned && result.savedProposalId) {
        setSignatureReviewId(result.savedProposalId);
        return;
      }
      onOpenChange(false);
    },
    onError: (err) => {
      if (err instanceof FinanceApiException && err.code === "VERSION_CONFLICT") {
        toast({ title: "Erro ao salvar", description: "Alguém salvou esta proposta depois que você a abriu. Feche e abra de novo para ver a versão atual.", variant: "destructive" });
        return;
      }
      const msg = err instanceof Error ? err.message : (typeof err === "object" && err !== null && "message" in err) ? (err as any).message : JSON.stringify(err);
      toast({ title: "Erro ao salvar", description: msg, variant: "destructive" });
    },
  });

  const catalogForCategory = (cat: string) => {
    switch (cat) {
      case "Cachoeira/Ingressos":
        return catalogItems.filter((c: any) => c.type === "waterfall");
      case "Experiências":
        return catalogItems.filter((c: any) => c.type === "experience");
      case "Hospedagens":
        return catalogItems.filter((c: any) => c.type === "accommodation");
      case "Serviços":
        return catalogItems.filter((c: any) => c.type === "service");
      case "Guia ATMOS":
        return [];
    }
  };

  // ─── Busy guides (already allocated in other proposals on same date) ───
  const { data: busyGuideData = [] } = useQuery({
    queryKey: ["busy-guides", startDate, proposalId],
    enabled: !!startDate,
    queryFn: async () => {
      const { data } = await db
        .from("proposal_day_items")
        .select("day_number, catalog_item_id, proposal_id, proposals!inner(start_date, id)")
        .eq("category", "Guia ATMOS")
        .not("catalog_item_id", "is", null);
      return data || [];
    },
  });

  const busyGuidesMap = useMemo(() => {
    const map = new Map<string, Set<string>>();
    busyGuideData.forEach((item: any) => {
      if (item.proposal_id === proposalId) return;
      const propStart = item.proposals?.start_date;
      if (!propStart) return;
      const dateKey = format(addDays(new Date(propStart), item.day_number - 1), "yyyy-MM-dd");
      if (!map.has(dateKey)) map.set(dateKey, new Set());
      map.get(dateKey)!.add(item.catalog_item_id);
    });
    return map;
  }, [busyGuideData, proposalId]);

  // Get guides available for a given day (filtered by waterfall + busy check)
  const guidesForDay = useCallback((dayNum: number) => {
    const waterfallId = getWaterfallForDay(dayNum);
    if (!waterfallId) return [];
    const guideIds = waterfallGuideMap.get(waterfallId);
    if (!guideIds) return [];
    const vt = dayVehicleType[dayNum] || "carroTurista";

    // Calculate real date for this day
    let busySet: Set<string> | undefined;
    if (startDate) {
      const dateKey = format(addDays(new Date(startDate), dayNum - 1), "yyyy-MM-dd");
      busySet = busyGuidesMap.get(dateKey);
    }

    return guides.filter((g: any) => {
      if (!guideIds.has(g.id)) return false;
      if (usesGuide4x4(vt) && !g.has_4x4) return false;
      if (busySet && busySet.has(g.id)) return false;
      return true;
    });
  }, [guides, waterfallGuideMap, getWaterfallForDay, dayVehicleType, startDate, busyGuidesMap]);

  // ─── Category totals bar ─────────────────────────────────────────
  const renderCategoryBar = () => {
    const totalWithAtmos = subtotal + atmosRevenue + accTotals.atmosRevenue;
    if (totalWithAtmos === 0) return null;
    return (
      <div className="flex h-3 rounded-full overflow-hidden w-full">
        {categories.map((cat) => {
          const pct = totalWithAtmos > 0 ? ((catTotals[cat] || 0) / totalWithAtmos) * 100 : 0;
          if (pct === 0) return null;
          return (
            <div
              key={cat}
              className={`${CATEGORY_COLORS[cat] || "bg-muted-foreground"} transition-all`}
              style={{ width: `${pct}%` }}
              title={`${cat}: ${formatBRL((catTotals[cat] || 0))} (${pct.toFixed(0)}%)`}
            />
          );
        })}
        {atmosRevenue > 0 && (
          <div
            className="bg-primary transition-all"
            style={{ width: `${(atmosRevenue / totalWithAtmos) * 100}%` }}
            title={`Serviço ATMOS: ${formatBRL(atmosRevenue)} (${((atmosRevenue / totalWithAtmos) * 100).toFixed(0)}%)`}
          />
        )}
      </div>
    );
  };

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor)
  );

  // ─── Day Card View ────────────────────────────────────────────────
  // §5.14 2.2–2.4 (decisão #12): alertas de veículo, guia e tarifa do dia. Não bloqueiam a edição.
  const guideAlertsForDay = (dayNum: number): string[] => {
    const alerts: string[] = [];
    const vt = dayVehicleType[dayNum] || "carroTurista";
    const waterfalls = grid.filter(c => c.day_number === dayNum && c.category === "Cachoeira/Ingressos" && c.catalog_item_id)
      .map(c => catalogItems.find((p: any) => p.id === c.catalog_item_id)).filter(Boolean) as any[];
    const uniqueWaterfalls = [...new Map(waterfalls.map(w => [w.id, w])).values()];
    const guideLines = grid.filter(c => c.day_number === dayNum && c.category === "Guia ATMOS" && c.catalog_item_id);
    const is4x4 = vt === "4x4Atmos" || vt === "4x4Guia";
    for (const w of uniqueWaterfalls) {
      if (waterfallRequires4x4(w) && !is4x4) alerts.push(`${w.name} exige 4×4: escolha 4×4 ATMOS ou 4×4 do guia.`);
    }
    const main = uniqueWaterfalls[0];
    for (const line of guideLines) {
      const guide = guides.find((g: any) => g.id === line.catalog_item_id);
      const name = guide?.name || line.item_name || "Guia";
      if (usesGuide4x4(vt) && guide && !guide.has_4x4) alerts.push(`${name} não tem 4×4 próprio (veículo do dia: 4×4 do guia).`);
      if (uniqueWaterfalls.some(w => waterfallRequires4x4(w)) && guide && !guide.has_4x4 && vt !== "4x4Atmos") alerts.push(`${name} não tem 4×4 e a cachoeira do dia exige 4×4.`);
      const limit = waterfallGuideLimit(main);
      if (limit && line.qty > limit) alerts.push(`${name} com ${line.qty} pessoas: o limite por guia em ${main.name} é ${limit}.`);
      if (usesGuide4x4(vt) && guide) {
        const capacity = guide.limit_4x4 ?? (guide.vehicle_seats ? guide.vehicle_seats - 1 : null);
        if (capacity && line.qty > capacity) alerts.push(`${name} com ${line.qty} pessoas: o 4×4 do guia leva ${capacity}.`);
      }
    }
    if (guideLines.length > 0) {
      const sum = guideLines.reduce((acc, c) => acc + (Number(c.qty) || 0), 0);
      if (sum !== numPeople) alerts.push(`${guideLines.length > 1 ? "As linhas de guia somam" : "A linha de guia tem"} ${sum} ${sum === 1 ? "pessoa" : "pessoas"}; o grupo tem ${numPeople}.`);
    }
    if (main && guideLines.length > 0) {
      const sale = guideSale(guideTariffs, main, vt, guideLines[0].qty || numPeople);
      if (sale.source === "missing") alerts.push(`${main.name}: faixa do guia a verificar (Produtos → Cachoeiras) — venda do guia sem valor de tabela.`);
    }
    return [...new Set(alerts)];
  };

  // Linhas sugeridas do itinerário: uma por item do dia (sem guia), com o nome do catálogo (PDF "Proposta visual").
  const suggestedItinerary = (dayNum: number): ItineraryLine[] => grid
    .filter(c => c.day_number === dayNum && c.category !== "Guia ATMOS" && isFilledLine(c) && (c.item_name || "").trim())
    .sort((a, b) => a.item_index - b.item_index)
    .filter((c, i, arr) => arr.findIndex(x => (x.catalog_item_id && x.catalog_item_id === c.catalog_item_id) || x.item_name === c.item_name) === i)
    .map(c => ({ key: `sug-${c._uid}`, time: "", text: c.item_name.trim(), item_id: c.id ?? null }));

  const renderDayCard = (dayNum: number) => {
    const isOpen = openDays[dayNum] ?? true;
    const dayTotal = dayTotals[dayNum] || 0;
    const dayItems = grid.filter((c) => c.day_number === dayNum).sort((a, b) => a.item_index - b.item_index);
    const filledCategories = [...new Set(dayItems.filter((it) => it.item_name || it.value > 0).map((it) => it.category))];
    const hasWaterfall = !!getWaterfallForDay(dayNum);
    const dayFilled = dayItems.filter(isFilledLine);
    const dayValidated = dayFilled.filter(isValidated).length;
    const dayProfit = moneySum(servicePerDay, ...dayFilled.map(c => lineFigures(c).profit));
    const dayDate = startDate ? addDays(parse(startDate, "yyyy-MM-dd", new Date()), dayNum - 1) : null;
    const dayAlerts = guideAlertsForDay(dayNum);
    const dayLodging = dayDate ? proposalAccommodations.filter(a => a.is_selected && a.checkin_date && a.checkout_date
      && format(dayDate, "yyyy-MM-dd") >= a.checkin_date && format(dayDate, "yyyy-MM-dd") < a.checkout_date) : [];

    // Build blocks of consecutive same-category items
    type Block = { category: string; items: DayItem[] };
    const blocks: Block[] = [];
    for (const item of dayItems) {
      if (blocks.length === 0 || blocks[blocks.length - 1].category !== item.category) {
        blocks.push({ category: item.category, items: [item] });
      } else {
        blocks[blocks.length - 1].items.push(item);
      }
    }

    const handleDragEnd = (event: DragEndEvent) => {
      const { active, over } = event;
      if (!over || active.id === over.id) return;
      const oldIndex = dayItems.findIndex((it) => it._uid === active.id);
      const newIndex = dayItems.findIndex((it) => it._uid === over.id);
      if (oldIndex !== -1 && newIndex !== -1) {
        reorderItems(dayNum, oldIndex, newIndex);
      }
    };

    const sortableIds = dayItems.map((it) => it._uid);

    return (
      <Collapsible
        open={isOpen}
        onOpenChange={(v) => setOpenDays((prev) => ({ ...prev, [dayNum]: v }))}
      >
        <Card className="border-border">
          <CollapsibleTrigger asChild>
            <button
              type="button"
              className="w-full flex items-center justify-between p-4 hover:bg-muted/30 transition-colors rounded-t-lg"
            >
              <div className="flex items-center gap-3">
                {isOpen ? <ChevronDown className="h-4 w-4 text-muted-foreground" /> : <ChevronRight className="h-4 w-4 text-muted-foreground" />}
                <span className="font-semibold text-sm">Dia {dayNum}{startDate ? (() => { const d = new Date(startDate + "T12:00:00"); d.setDate(d.getDate() + dayNum - 1); return ` — ${String(d.getDate()).padStart(2,"0")}/${String(d.getMonth()+1).padStart(2,"0")}/${String(d.getFullYear()).slice(-2)}`; })() : ""}</span>
                {!isOpen && filledCategories.length > 0 && (
                  <div className="flex gap-1">
                    {filledCategories.map((cat) => (
                      <span key={cat} className={`w-2 h-2 rounded-full ${CATEGORY_COLORS[cat] || "bg-muted-foreground"} shrink-0`} title={cat} />
                    ))}
                  </div>
                )}
                {(() => {
                  const hasGuide = grid.some(c => c.day_number === dayNum && c.category === "Guia ATMOS" && c.catalog_item_id);
                  const hasAnyItem = grid.some(c => c.day_number === dayNum && (c.catalog_item_id || c.item_name));
                  if (hasAnyItem && !hasGuide) {
                    return (
                      <span className="text-xs text-amber-600 flex items-center gap-1">
                        <AlertCircle className="h-3 w-3" /> Guia não atribuído
                      </span>
                    );
                  }
                  return null;
                })()}
              </div>
              <div className="flex items-center gap-3">
                <div className="flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
                  <Select
                    value={dayVehicleType[dayNum] || "carroTurista"}
                    onValueChange={(v) => handleVehicleTypeChange(dayNum, v)}
                  >
                    <SelectTrigger
                      className="h-7 text-xs w-[150px]"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <Car className="h-3 w-3 mr-1 shrink-0" />
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {(Object.keys(dayVehicleLabels) as DayVehicle[]).map(v => (
                        <SelectItem key={v} value={v}>{dayVehicleLabels[v]}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <VehicleReplicatePopover 
                    dayNum={dayNum} 
                    vehicleType={dayVehicleType[dayNum] || "carroTurista"} 
                    numDays={numDays}
                    onApply={(targetDays) => targetDays.forEach(d => handleVehicleTypeChange(d, dayVehicleType[dayNum] || "carroTurista"))}
                  />
                </div>
                <div className="text-right text-[10px] tabular-nums leading-tight">
                  <div className={dayProfit < 0 ? "text-destructive font-semibold" : "text-green-700 font-semibold"}>Lucro do dia {formatBRL(dayProfit)}</div>
                  <div className={dayFilled.length > 0 && dayValidated < dayFilled.length ? "text-amber-700" : "text-muted-foreground"}>{dayValidated}/{dayFilled.length} validados</div>
                </div>
                <div className="text-right">
                  <Badge variant="outline" className="tabular-nums text-xs">
                    Total: {formatBRL(moneySum(dayTotal, servicePerDay))}
                  </Badge>
                  {numPeople > 1 && (
                    <div className="text-[10px] text-muted-foreground tabular-nums mt-0.5">
                      {formatBRL((numPaying > 0 ? moneySum(dayTotal, servicePerDay) / numPaying : 0))}/pagante
                    </div>
                  )}
                </div>
              </div>
            </button>
          </CollapsibleTrigger>

          <CollapsibleContent>
            <CardContent className="pt-0 pb-4 px-4 space-y-3">
              {dayAlerts.length > 0 && (
                <div className="p-2 rounded-md bg-amber-50 border border-amber-200 text-amber-800 text-[11px] space-y-0.5" data-testid={`day-alerts-${dayNum}`}>
                  {dayAlerts.map((a, i) => (
                    <div key={i} className="flex items-start gap-1.5"><AlertTriangle className="h-3.5 w-3.5 shrink-0" /><span>{a}</span></div>
                  ))}
                </div>
              )}
              <Textarea
                className="text-sm min-h-[48px] resize-none"
                placeholder="Descreva o dia: roteiro, horários, o que esperar..."
                rows={2}
                value={dayDescriptions[dayNum] || ""}
                onChange={(e) => setDayDescriptions(prev => ({ ...prev, [dayNum]: e.target.value }))}
              />

              <details className="text-sm" open={!!(dayDisplay[dayNum]?.title || dayDisplay[dayNum]?.highlights) || undefined}>
                <summary className="cursor-pointer text-xs text-muted-foreground">Título do dia e "Neste dia" na página do cliente</summary>
                <div className="mt-2 grid gap-2 md:grid-cols-2">
                  {(["title", "highlights"] as const).map(k => {
                    const cells = dayItems as { category: string; item_name: string }[];
                    const props = {
                      value: dayDisplay[dayNum]?.[k] ?? "",
                      onChange: (e: { target: { value: string } }) => { const v = e.target.value; setDayDisplay(prev => ({ ...prev, [dayNum]: { title: "", highlights: "", ...prev[dayNum], [k]: v } })); setDayDisplayDirty(true); setIsDirty(true); },
                    };
                    return k === "title"
                      ? <Input key={k} {...props} maxLength={120} aria-label={`Título do dia ${dayNum}`} placeholder={`Automático: ${proposalDayTitle(null, cells, `Dia ${dayNum}`)}`} className="h-9 text-sm" />
                      : <Textarea key={k} {...props} rows={2} aria-label={`Neste dia, dia ${dayNum}`} placeholder={dayHighlights(null, cells).length ? `Automático (um por linha):\n${dayHighlights(null, cells).join("\n")}` : "Destaques do dia, um por linha"} className="min-h-[36px] text-sm" />;
                  })}
                </div>
              </details>

              <ItineraryLinesEditor
                dayNumber={dayNum}
                lines={itineraryLines[dayNum] ?? null}
                suggested={suggestedItinerary(dayNum)}
                onChange={(next) => { setItineraryLines(prev => ({ ...prev, [dayNum]: next })); setItineraryDirty(true); setIsDirty(true); }}
              />

              {dayItems.length > 0 && (
                <div className={`grid ${LINE_COLS} gap-2 pl-6 pr-[34px] text-[10px] text-muted-foreground`}>
                  <span>Produto</span><span>Variação / detalhe</span><span className="text-center">Qtd</span>
                  <span className="text-right">Custo un.</span><span className="text-right">Venda un.</span>
                  <span className="text-right">Custo total</span><span className="text-right">Venda total</span><span className="text-right">Lucro</span>
                  <span className="text-center" title="Fornecedor emite NF">NF</span>
                  <span className="text-center" title="Mostrar ao cliente">Cliente</span>
                  <span className="text-center" title="Custo validado">✓</span>
                </div>
              )}
              <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
                <SortableContext items={sortableIds} strategy={verticalListSortingStrategy}>
                  {blocks.map((block, blockIdx) => {
                    const cat = block.category;
                    const allBlockItems = block.items;
                    const cellItems = onlyPendingValidation ? allBlockItems.filter(c => isFilledLine(c) && !isValidated(c)) : allBlockItems;
                    if (cellItems.length === 0) return null;
                    const isGuia = cat === "Guia ATMOS";
                    const catCatalog = isGuia ? [] : catalogForCategory(cat);
                    const dayGuides = isGuia ? guidesForDay(dayNum) : [];
                    const catColor = CATEGORY_COLORS[cat] || "bg-muted-foreground";
                    const lastItemIndex = allBlockItems[allBlockItems.length - 1].item_index;
                    const isLodging = cat === LODGING_CATEGORY;

                    return (
                      <div key={blockIdx} className="space-y-2">
                        <div className="flex items-center gap-2">
                          <div className={`w-2 h-2 rounded-full ${catColor} shrink-0`} />
                          <span className="text-xs font-medium text-muted-foreground uppercase tracking-wide">{cat}</span>
                          {isGuia && !hasWaterfall && (
                            <span className="text-xs text-amber-600 flex items-center gap-1">
                              <AlertCircle className="h-3 w-3" /> Escolha a Cachoeira primeiro
                            </span>
                          )}
                          {isLodging && (
                            <span className="text-[10px] rounded px-1.5 py-0.5 bg-amber-50 text-amber-800 border border-amber-200">
                              Mover para Hospedagens do Roteiro
                            </span>
                          )}
                        </div>

                        {cellItems.map((cell) => {
                          const fig = lineFigures(cell);
                          const ref = catalogUnit(cell);
                          const nf = supplierIssuesInvoice(cell);
                          const costAbove = fig.revenue > 0 && fig.cost > fig.revenue;
                          return (
                          <SortableItem key={cell._uid} id={cell._uid}>
                            <div className="space-y-1">
                              <div className="flex items-center gap-1">
                                <div className={`grid ${LINE_COLS} gap-2 items-center flex-1`}>
                                {isGuia ? (
                                  hasWaterfall ? (
                                    <SearchableCatalogCombobox
                                      value={cell.catalog_item_id}
                                      placeholder="Selecionar guia"
                                      options={[
                                        { id: "custom", label: "Atribuir Guia" },
                                        ...dayGuides.map((g: any) => {
                                          const waterfallId = getWaterfallForDay(dayNum);
                                          const waterfallProduct = waterfallId ? catalogItems.find((c: any) => c.id === waterfallId) : null;
                                          const vt = dayVehicleType[dayNum] || "carroTurista";
                                          const salePrice = getGuideSalePrice(waterfallProduct, vt, cell.qty) || Number(g.daily_rate);
                                          return { id: g.id, label: `${g.name}${!g.is_active ? " (Rascunho)" : ""}`, price: salePrice };
                                        })
                                      ]}
                                      onSelect={(v) => v === "custom"
                                        ? updateCell(dayNum, cat, cell.item_index, { catalog_item_id: null, value: 0 })
                                        : selectCatalogItem(dayNum, cat, cell.item_index, v)
                                      }
                                    />
                                  ) : <span />
                                ) : catCatalog.length > 0 ? (
                                  <SearchableCatalogCombobox
                                    value={cell.catalog_item_id}
                                    placeholder="Selecionar do catálogo"
                                    options={[
                                      { id: "custom", label: "Livre" },
                                      ...catCatalog.map((c: any) => ({ 
                                        id: c.id, 
                                        label: `${c.name}${!c.is_active ? " (Rascunho)" : ""}`, 
                                        price: Number(c.unit_price) 
                                      }))
                                    ]}
                                    onSelect={(v) => v === "custom"
                                      ? updateCell(dayNum, cat, cell.item_index, { catalog_item_id: null })
                                      : selectCatalogItem(dayNum, cat, cell.item_index, v)
                                    }
                                  />
                                ) : (
                                  <TextCell
                                    className="h-8 text-xs"
                                    placeholder="Nome do item"
                                    value={cell.item_name}
                                    onCommit={(v) => updateCell(dayNum, cat, cell.item_index, { item_name: v })}
                                  />
                                )}

                                {cell.catalog_item_id && (catalogItems.find(c => c.id === cell.catalog_item_id)?.variables?.variations || []).length > 0 ? (
                                  <VariationSelect
                                    numPeople={numPeople}
                                    productId={cell.catalog_item_id}
                                    value={cell.variation_id}
                                    onSelect={(vId) => selectVariation(dayNum, cat, cell.item_index, vId)}
                                    catalogItems={catalogItems}
                                  />
                                ) : (
                                  <TextCell
                                    className="h-8 text-xs"
                                    placeholder={catCatalog.length > 0 || isGuia ? "Nome / detalhe" : "Detalhe"}
                                    value={cell.item_name}
                                    onCommit={(v) => updateCell(dayNum, cat, cell.item_index, { item_name: v })}
                                  />
                                )}

                                <NumericCell
                                  className="h-8 text-xs tabular-nums text-center"
                                  inputMode="numeric"
                                  title="Qtd"
                                  value={cell.qty}
                                  onCommit={(newQty) => {
                                    const q = Math.max(Math.round(newQty), 1);
                                    if (isGuia && cell.catalog_item_id) {
                                      const waterfallId = getWaterfallForDay(dayNum);
                                      if (waterfallId) {
                                        const waterfallProduct = catalogItems.find((c: any) => c.id === waterfallId);
                                        const vt = dayVehicleType[dayNum] || "carroTurista";
                                        const salePrice = getGuideSalePrice(waterfallProduct, vt, q) || cell.value;
                                        const gwp = gwpMap.get(`${cell.catalog_item_id}__${waterfallId}`);
                                        const guideCost = gwp ? getGuidePrice(gwp, vt, q) : cell.cost;
                                        updateCell(dayNum, cat, cell.item_index, { qty: q, value: salePrice, cost: guideCost });
                                      }
                                    } else {
                                      updateCell(dayNum, cat, cell.item_index, { qty: q }, true);
                                    }
                                  }}
                                />

                                <CurrencyInput
                                  className={cn("h-8 text-xs text-right tabular-nums", ref && differs(fig.unitCost, ref.cost) && "bg-amber-50 border-amber-300")}
                                  aria-label="Custo unitário"
                                  title={ref && differs(fig.unitCost, ref.cost) ? `Cadastro: ${formatBRL(ref.cost)}` : undefined}
                                  placeholder="R$ 0,00"
                                  value={fig.unitCost}
                                  commitOnBlur
                                  onValueChange={(raw) => updateCell(dayNum, cat, cell.item_index, { cost: raw }, true)}
                                />
                                <div className="space-y-0.5">
                                  <CurrencyInput
                                    className={cn("h-8 text-xs text-right tabular-nums", ref && differs(cell.value, ref.sale) && "bg-amber-50 border-amber-300")}
                                    aria-label="Valor do item"
                                    title={ref && differs(cell.value, ref.sale) ? `Cadastro: ${formatBRL(ref.sale)}` : undefined}
                                    placeholder="R$ 0,00"
                                    value={cell.value}
                                    commitOnBlur
                                    onValueChange={(raw) => {
                                      const effCost = getEffectiveCost(cell);
                                      if (raw < effCost && effCost > 0) {
                                        toast({ title: "Valor de venda menor que custo real", variant: "destructive" });
                                      }
                                      const v = effCost > 0 ? Math.max(raw, effCost) : raw;
                                      updateCell(dayNum, cat, cell.item_index, { value: v }, true);
                                    }}
                                  />
                                  {cell.catalog_item_id && !isGuia && (
                                    <div className="text-[9px] text-muted-foreground text-right leading-none pr-1">
                                      {pricingTypeLabels[pricingTypeOf(catalogItems.find(x => x.id === cell.catalog_item_id))] ?? ""}
                                    </div>
                                  )}
                                </div>
                                <span className="text-xs text-right tabular-nums text-muted-foreground">{formatBRL(fig.cost)}</span>
                                <span className="text-xs text-right tabular-nums">{isFilledLine(cell) && !(Number(cell.value) > 0) ? <span className="text-emerald-700 font-medium">{freeLabel(cell)}</span> : formatBRL(fig.revenue)}</span>
                                <span className={cn("text-xs text-right tabular-nums leading-tight", fig.profit < 0 || costAbove ? "text-destructive font-semibold" : "text-green-700")}
                                  title={costAbove ? "Custo maior que a venda" : undefined}>
                                  {costAbove && <AlertTriangle className="inline h-3 w-3 mr-0.5" />}{formatBRL(fig.profit)}
                                  <span className="block text-[9px] text-muted-foreground">{pctLabel(fig.pct)}</span>
                                </span>
                                <span className={cn("text-[9px] font-bold text-center rounded px-0.5", nf === true ? "text-green-700" : nf === false ? "text-amber-700" : "text-muted-foreground")}
                                  title={nf === true ? "Fornecedor emite NF" : nf === false ? "Fornecedor não emite NF" : "NF: a verificar"}>
                                  {nf === true ? "NF" : nf === false ? "s/NF" : "—"}
                                </span>
                                <div className="flex justify-center">
                                  <Checkbox aria-label="Mostrar ao cliente" checked={cell.show_to_client !== false}
                                    onCheckedChange={(v) => updateCell(dayNum, cat, cell.item_index, { show_to_client: v === true })} />
                                </div>
                                <div className="flex justify-center">
                                  <Checkbox aria-label="Custo validado" checked={isValidated(cell)} disabled={!isFilledLine(cell)}
                                    title={cell.validated_at && cell.validation_change !== "clear" ? `Validado em ${format(new Date(cell.validated_at), "dd/MM/yy HH:mm")}` : undefined}
                                    onCheckedChange={(v) => toggleValidated(cell, v === true)} />
                                </div>
                                </div>

                                {/* Action buttons */}
                                <div className="flex flex-col gap-0.5 shrink-0">
                                  <ReplicatePopover 
                                    cell={cell} 
                                    numDays={numDays} 
                                    dayNum={dayNum}
                                    onReplicate={(targetDays) => applyItemToDays(cell, targetDays)}
                                  />
                                  <Button
                                    type="button"
                                    size="icon"
                                    variant="ghost"
                                    className="h-6 w-6 text-destructive"
                                    onClick={() => removeCellItem(dayNum, cat, cell.item_index)}
                                  >
                                    <Trash2 className="h-3 w-3" />
                                  </Button>
                                </div>
                              </div>
                              {isAudiovisual(cell) ? <AudiovisualFields value={cell.description} onCommit={(v) => updateCell(dayNum, cat, cell.item_index, { description: v })} /> : <TextCell
                                className="h-6 text-[11px] text-muted-foreground pl-10"
                                placeholder="Horários, observações..."
                                value={cell.description || ""}
                                onCommit={(v) => updateCell(dayNum, cat, cell.item_index, { description: v })}
                              />}
                            </div>
                          </SortableItem>
                          );
                        })}

                        {!isLodging && (
                          <button
                            type="button"
                            className="text-xs text-primary hover:underline pl-4"
                            onClick={() => addCellItem(dayNum, cat, lastItemIndex)}
                          >
                            + adicionar item
                          </button>
                        )}
                      </div>
                    );
                  })}
                </SortableContext>
              </DndContext>

              {/* Serviço ATMOS: linha automática em todo dia (calculada, não gravada) — §5.14 2.1 */}
              {servicePerDay > 0 && (
                <div className={`grid ${LINE_COLS} gap-2 items-center pl-6 pr-[34px] py-1.5 rounded-md bg-primary/[0.05] text-xs`}>
                  <span className="font-medium">Serviço ATMOS</span>
                  <span className="text-muted-foreground text-[10px]">por pessoa/dia · automático</span>
                  <span className="text-center tabular-nums">{numPeople}</span>
                  <span className="text-right tabular-nums text-muted-foreground">{formatBRL(0)}</span>
                  <span className="text-right tabular-nums">{formatBRL(atmosService.price_per_person_day)}</span>
                  <span className="text-right tabular-nums text-muted-foreground">{formatBRL(0)}</span>
                  <span className="text-right tabular-nums">{formatBRL(servicePerDay)}</span>
                  <span className="text-right tabular-nums text-green-700">{formatBRL(servicePerDay)}</span>
                  <span /><span /><span />
                </div>
              )}
              {dayLodging.length > 0 && (
                <div className="text-[11px] text-muted-foreground rounded-md border border-dashed border-border px-3 py-1.5">
                  Hospedagem: {dayLodging.map(a => a.product_name).join(" · ")} — valores no bloco Hospedagens do Roteiro
                </div>
              )}

              {/* Add item dropdown — creates a NEW block at the end */}
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button type="button" variant="outline" size="sm" className="w-full mt-1">
                    <Plus className="h-3.5 w-3.5 mr-1.5" /> Adicionar item ao Dia {dayNum}
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start" className="w-56">
                  {categories.filter(cat => cat !== LODGING_CATEGORY && cat !== GENERAL_CATEGORY).map((cat) => (
                    <DropdownMenuItem key={cat} onClick={() => addCellItem(dayNum, cat)}>
                      <span className={`w-2 h-2 rounded-full ${CATEGORY_COLORS[cat] || "bg-muted-foreground"} shrink-0 mr-2`} />
                      {cat}
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuContent>
              </DropdownMenu>
            </CardContent>
          </CollapsibleContent>
        </Card>
      </Collapsible>
    );
  };

  // ─── Itens gerais da viagem (dia 0) — §5.14 4.1, decisão #10 ────────
  const generalOptions = useMemo(() => catalogItems
    .filter((c: any) => c.type !== "accommodation")
    .sort((a: any, b: any) => Number(b.category === "extra") - Number(a.category === "extra") || String(a.name).localeCompare(String(b.name)))
    .map((c: any) => ({ id: c.id, label: `${c.name}${!c.is_active ? " (Rascunho)" : ""}`, price: Number(c.unit_price) })), [catalogItems]);
  const addGeneralItem = () => {
    setIsDirty(true);
    setGrid((prev) => {
      const general = prev.filter(c => c.day_number === GENERAL_DAY);
      const maxIdx = general.length > 0 ? Math.max(...general.map(e => e.item_index)) : -1;
      return [...prev, { ...newDayItem(GENERAL_DAY, GENERAL_CATEGORY, maxIdx + 1, numPeople), day_label: GENERAL_CATEGORY, qty: 1 }];
    });
  };
  const renderGeneralItems = () => {
    const items = grid.filter(c => c.day_number === GENERAL_DAY).sort((a, b) => a.item_index - b.item_index);
    const shown = onlyPendingValidation ? items.filter(c => isFilledLine(c) && !isValidated(c)) : items;
    const totals = items.filter(isFilledLine).map(lineFigures);
    return (
      <div className="rounded-[2rem] p-6 md:p-8 space-y-4 bg-white shadow-sm border border-black/[0.04]">
        <div className="flex items-center justify-between">
          <h4 className="font-black text-sm uppercase tracking-widest flex items-center gap-2">
            <ClipboardList className="h-4 w-4 text-primary" />
            Itens gerais da viagem
          </h4>
          <span className="text-[11px] text-muted-foreground">{items.filter(isFilledLine).filter(isValidated).length}/{items.filter(isFilledLine).length} validados</span>
        </div>
        <p className="text-xs text-muted-foreground">Seguro, staff, equipe, verba de segurança e outros custos da viagem toda. "Cliente" desmarcado: entra no preço, mas não aparece listado na proposta.</p>
        {shown.length > 0 && (
          <div className={`grid ${LINE_COLS} gap-2 pr-[34px] text-[10px] text-muted-foreground`}>
            <span>Produto</span><span>Nome / detalhe</span><span className="text-center">Qtd</span>
            <span className="text-right">Custo un.</span><span className="text-right">Venda un.</span>
            <span className="text-right">Custo total</span><span className="text-right">Venda total</span><span className="text-right">Lucro</span>
            <span className="text-center">NF</span><span className="text-center">Cliente</span><span className="text-center">✓</span>
          </div>
        )}
        {shown.map((cell) => {
          const fig = lineFigures(cell);
          const ref = catalogUnit(cell);
          const nf = supplierIssuesInvoice(cell);
          const product = cell.catalog_item_id ? catalogItems.find((x: any) => x.id === cell.catalog_item_id) : null;
          const upd = (patch: Partial<DayItem>, userEdit = false) => updateCell(GENERAL_DAY, cell.category, cell.item_index, patch, userEdit);
          return (
            <div key={cell._uid} className="space-y-1 border-b border-border/50 pb-2">
              <div className="flex items-center gap-1">
                <div className={`grid ${LINE_COLS} gap-2 items-center flex-1`}>
                  <SearchableCatalogCombobox
                    value={cell.catalog_item_id}
                    placeholder="Selecionar do catálogo"
                    options={[{ id: "custom", label: "Fora do catálogo" }, ...generalOptions]}
                    onSelect={(v) => v === "custom"
                      ? upd({ catalog_item_id: null, variation_id: null })
                      : selectCatalogItem(GENERAL_DAY, cell.category, cell.item_index, v)}
                  />
                  {cell.catalog_item_id && (product?.variables?.variations || []).length > 0 ? (
                    <VariationSelect numPeople={numPeople} productId={cell.catalog_item_id} value={cell.variation_id}
                      onSelect={(vId) => selectVariation(GENERAL_DAY, cell.category, cell.item_index, vId)} catalogItems={catalogItems} />
                  ) : (
                    <TextCell className="h-8 text-xs" placeholder="Nome do item" value={cell.item_name} onCommit={(v) => upd({ item_name: v })} />
                  )}
                  <NumericCell className="h-8 text-xs tabular-nums text-center" inputMode="numeric" title="Qtd" value={cell.qty}
                    onCommit={(q) => upd({ qty: Math.max(Math.round(q), 1) }, true)} />
                  <CurrencyInput className={cn("h-8 text-xs text-right tabular-nums", ref && differs(fig.unitCost, ref.cost) && "bg-amber-50 border-amber-300")}
                    aria-label="Custo unitário do item geral" placeholder="R$ 0,00" value={fig.unitCost} commitOnBlur
                    title={ref && differs(fig.unitCost, ref.cost) ? `Cadastro: ${formatBRL(ref.cost)}` : undefined}
                    onValueChange={(raw) => upd({ cost: raw }, true)} />
                  <div className="space-y-0.5">
                    <CurrencyInput className={cn("h-8 text-xs text-right tabular-nums", ref && differs(cell.value, ref.sale) && "bg-amber-50 border-amber-300")}
                      aria-label="Venda unitária do item geral" placeholder="R$ 0,00" value={cell.value} commitOnBlur
                      title={ref && differs(cell.value, ref.sale) ? `Cadastro: ${formatBRL(ref.sale)}` : undefined}
                      onValueChange={(raw) => upd({ value: raw }, true)} />
                    {product && <div className="text-[9px] text-muted-foreground text-right leading-none pr-1">{pricingTypeLabels[pricingTypeOf(product)] ?? ""}</div>}
                  </div>
                  <span className="text-xs text-right tabular-nums text-muted-foreground">{formatBRL(fig.cost)}</span>
                  <span className="text-xs text-right tabular-nums">{formatBRL(fig.revenue)}</span>
                  <span className={cn("text-xs text-right tabular-nums leading-tight", fig.profit < 0 ? "text-destructive font-semibold" : "text-green-700")}>
                    {formatBRL(fig.profit)}<span className="block text-[9px] text-muted-foreground">{pctLabel(fig.pct)}</span>
                  </span>
                  <span className={cn("text-[9px] font-bold text-center", nf === true ? "text-green-700" : nf === false ? "text-amber-700" : "text-muted-foreground")}>
                    {nf === true ? "NF" : nf === false ? "s/NF" : "—"}
                  </span>
                  <div className="flex justify-center">
                    <Checkbox aria-label="Mostrar ao cliente" checked={cell.show_to_client !== false} onCheckedChange={(v) => upd({ show_to_client: v === true })} />
                  </div>
                  <div className="flex justify-center">
                    <Checkbox aria-label="Custo validado" checked={isValidated(cell)} disabled={!isFilledLine(cell)} onCheckedChange={(v) => toggleValidated(cell, v === true)} />
                  </div>
                </div>
                <Button type="button" size="icon" variant="ghost" className="h-7 w-7 text-destructive shrink-0" aria-label="Remover item geral"
                  onClick={() => removeCellItem(GENERAL_DAY, cell.category, cell.item_index)}>
                  <Trash2 className="h-3.5 w-3.5" />
                </Button>
              </div>
              <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,1.4fr)] gap-2 pr-[34px]">
                <Select value={cell.account_id || "none"} onValueChange={(v) => upd({ account_id: v === "none" ? null : v })}>
                  <SelectTrigger className="h-7 text-[11px]" aria-label="Conta do plano"><SelectValue placeholder="Conta" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">Conta: a verificar</SelectItem>
                    {costAccounts.map((a) => <SelectItem key={a.id} value={a.id}>{a.code} {a.name}</SelectItem>)}
                  </SelectContent>
                </Select>
                <Select value={cell.supplier_id || "none"} onValueChange={(v) => upd({ supplier_id: v === "none" ? null : v })}>
                  <SelectTrigger className="h-7 text-[11px]" aria-label="Fornecedor"><SelectValue placeholder="Fornecedor" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">Fornecedor não informado</SelectItem>
                    {costSuppliers.map((sup) => <SelectItem key={sup.id} value={sup.id}>{sup.name}</SelectItem>)}
                  </SelectContent>
                </Select>
                {isAudiovisual(cell) ? <AudiovisualFields value={cell.description} onCommit={(v) => upd({ description: v })} />
                  : <TextCell className="h-7 text-[11px] text-muted-foreground" placeholder="Observações" value={cell.description || ""} onCommit={(v) => upd({ description: v })} />}
              </div>
            </div>
          );
        })}
        <Button type="button" size="sm" variant="outline" onClick={addGeneralItem}>
          <Plus className="h-3.5 w-3.5 mr-1" /> Adicionar item geral
        </Button>
        {totals.length > 0 && (
          <div className="flex justify-end gap-6 text-xs font-semibold pt-2 border-t border-border tabular-nums">
            <span>Custo {formatBRL(moneySum(...totals.map(t => t.cost)))}</span>
            <span>Venda {formatBRL(moneySum(...totals.map(t => t.revenue)))}</span>
            <span>Lucro {formatBRL(moneySum(...totals.map(t => t.profit)))}</span>
          </div>
        )}
      </div>
    );
  };

  const renderPricingControls = () => (
<div className="grid grid-cols-3 gap-2 pt-2">
            <div className="space-y-1">
              <Label className="text-xs">Desc. %</Label>
              <Input className="h-8 text-sm tabular-nums" type="number" step="0.01" min={0} max={100} value={discountPercent || ""} onChange={(e) => setDiscountPercent(parseFloat(e.target.value) || 0)} />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">Desc. R$</Label>
              <CurrencyInput aria-label="Desconto em reais" className="h-8 text-sm tabular-nums" min={0} value={discountFixed} onValueChange={setDiscountFixed} />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">Imp. %</Label>
              <Input className="h-8 text-sm tabular-nums" type="number" step="0.01" min={0} max={99.99} value={taxPercent || ""} onChange={(e) => setTaxPercent(parseFloat(e.target.value) || 0)} />
            </div>
          </div>
  );

  // ─── Sticky Financial Summary ─────────────────────────────────────
  const renderFinancialSummary = () => {
    if (pricing.error) return <div className="border border-destructive rounded-lg p-4 space-y-3"><p role="alert" className="text-sm text-destructive">Total indisponível: {pricing.error}</p>{renderPricingControls()}</div>;
    const totalWithAtmos = subtotal + atmosRevenue + accTotals.atmosRevenue;
    return (
      <div className="border border-border rounded-lg p-4 space-y-4 bg-muted/20">
        {/* ── BLOCO 1: Orçamento do Cliente ── */}
        <div className="space-y-3">
          <h4 className="font-semibold text-sm">Orçamento do Cliente</h4>

          {renderCategoryBar()}

          {/* Category breakdown with % */}
          <div className="space-y-1">
            {categories.map((cat) => {
              const val = catTotals[cat] || 0;
              if (val === 0) return null;
              const pct = totalWithAtmos > 0 ? (val / totalWithAtmos) * 100 : 0;
              return (
                <div key={cat} className="flex justify-between text-xs">
                  <span className="flex items-center gap-1.5">
                    <span className={`w-2 h-2 rounded-full ${CATEGORY_COLORS[cat] || "bg-muted-foreground"}`} />
                    {cat}
                  </span>
                  <span className="tabular-nums">{formatBRL(val)} <span className="text-muted-foreground">({pct.toFixed(0)}%)</span></span>
                </div>
              );
            })}
            {atmosRevenue > 0 && (
              <div className="flex justify-between text-xs">
                <span className="flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-primary" />
                  Serviço ATMOS
                </span>
                <span className="tabular-nums">{formatBRL(atmosRevenue)} <span className="text-muted-foreground">({totalWithAtmos > 0 ? ((atmosRevenue / totalWithAtmos) * 100).toFixed(0) : 0}%)</span></span>
              </div>
            )}
            {accTotals.atmosRevenue > 0 && (
              <div className="flex justify-between text-xs">
                <span className="flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-primary" />
                  Hospedagem (ATMOS)
                </span>
                <span className="tabular-nums">{formatBRL(accTotals.atmosRevenue)} <span className="text-muted-foreground">({totalWithAtmos > 0 ? ((accTotals.atmosRevenue / totalWithAtmos) * 100).toFixed(0) : 0}%)</span></span>
              </div>
            )}
          </div>

          <div className="border-t border-border pt-3 space-y-1.5 text-sm">
            <div className="flex justify-between">
              <span className="text-muted-foreground">Roteiro (itens + Serviço ATMOS)</span>
              <span className="tabular-nums">{formatBRL(moneySum(subtotal, atmosRevenue))}</span>
            </div>
            {accTotals.atmosRevenue > 0 && (
              <div className="flex justify-between">
                <span className="text-muted-foreground">+ Hospedagem via ATMOS</span>
                <span className="tabular-nums">{formatBRL(accTotals.atmosRevenue)}</span>
              </div>
            )}
            <div className="flex justify-between font-medium">
              <span>Receita bruta</span>
              <span className="tabular-nums">{formatBRL(grossRevenue)}</span>
            </div>
            {discountValue > 0 && (
              <div className="flex justify-between text-destructive">
                <span>Desconto{discountPercent > 0 ? ` (${discountPercent}%)` : ""}{!isV2 ? " — só sobre os itens (regra antiga)" : ""}</span>
                <span className="tabular-nums">− {formatBRL(discountValue)}</span>
              </div>
            )}
            <div className="flex justify-between font-medium">
              <span>Receita líquida</span>
              <span className="tabular-nums">{formatBRL(groupTotalPreTax)}</span>
            </div>
            {taxValue > 0 && (
              <div className="flex justify-between text-xs">
                <span className="text-muted-foreground">+ Imposto {taxPercent}% (por dentro)</span>
                <span className="tabular-nums">+ {formatBRL(taxValue)}</span>
              </div>
            )}
            <div className="flex justify-between font-bold text-lg pt-2 border-t-2 border-foreground/20">
              <span>Total cobrado</span>
              <span className="tabular-nums">{formatBRL(totalCharged)}</span>
            </div>
            {numPaying > 0 && (
              <div className="flex justify-between text-muted-foreground text-xs">
                <span>Por pagante ({numPaying})</span>
                <span className="tabular-nums">{formatBRL(pricePerPerson)}</span>
              </div>
            )}
            {numCourtesies > 0 && (
              <div className="flex justify-between text-xs text-amber-600">
                <span>Cortesias ({numCourtesies})</span>
                <span className="tabular-nums">Rateio entre {numPaying} pagantes</span>
              </div>
            )}
            {allocation && allocation.upperCount > 0 && (
              <p className="text-[11px] text-muted-foreground">Arredondamento do rateio (antes do imposto): {allocation.lowerCount} × {formatBRL(allocation.lowerAmount)} + {allocation.upperCount} × {formatBRL(allocation.upperAmount)}</p>
            )}
            {numPeople > 1 && accVariants.length > 0 && (
              <div className="space-y-1 mt-1 p-2 rounded-md border border-primary/20 bg-primary/5">
                <p className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wide">Por pagante por modalidade (antes do imposto)</p>
                {accVariants.length > 1 && numCourtesies > 0 && <p className="text-xs text-amber-700">Distribuição por modalidade pendente de definição. A média financia o total do grupo e não define preços individuais por quarto.</p>}
                {numCourtesies === 0 && accVariants.map(v => (
                  <div key={v.type} className="flex justify-between text-xs">
                    <span>{v.label}</span><span>{formatBRL((basePerPerson + v.revenuePerPerson))}</span>
                  </div>
                ))}
                <div className="flex justify-between text-xs border-t border-border pt-1 mt-1">
                  <span className="text-muted-foreground">Base (sem hosp.)</span>
                  <span className="tabular-nums">{formatBRL(basePerPerson)}</span>
                </div>
              </div>
            )}
            {directLodgingRevenue > 0 && (
              <div className="flex justify-between text-xs text-muted-foreground border-t border-dashed border-border pt-1.5">
                <span>Hospedagem paga direto ao hotel (informativo, fora do total)</span>
                <span className="tabular-nums">{formatBRL(directLodgingRevenue)}</span>
              </div>
            )}
            {sentTotalChanged && (
              <div role="alert" className="flex items-start gap-2 p-2 rounded-md bg-amber-50 border border-amber-200 text-amber-800 text-xs">
                <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                <span>Esta proposta já foi enviada. O total muda de {formatBRL(storedCalc!.total)} para {formatBRL(totalCharged)} ao salvar{storedCalc!.version === CALC_V1 ? " (inclui a correção do cálculo: desconto sobre a receita bruta)" : ""}.</span>
              </div>
            )}
            {!isV2 && (
              <p className="text-[11px] text-muted-foreground">Proposta aprovada/assinada antes da correção do cálculo: mantém a regra antiga.</p>
            )}
          </div>

          {renderPricingControls()}
        </div>

        {/* ── BLOCO 2: DRE — Análise de Lucro ATMOS ── */}
        <div className="space-y-2 border-t-2 border-primary/30 pt-3">
          <h4 className="font-semibold text-sm flex items-center gap-1.5">
            <TrendingUp className="h-3.5 w-3.5 text-primary" />
            DRE — Análise de Lucro
          </h4>

            <div className="space-y-1 text-xs">
              <div className="flex justify-between font-medium">
                <span>Receita bruta</span>
                <span className="tabular-nums">{formatBRL(grossRevenue)}</span>
              </div>
              <div className="flex justify-between text-muted-foreground pl-2">
                <span>Itens do roteiro</span><span className="tabular-nums">{formatBRL(subtotal)}</span>
              </div>
              {atmosRevenue > 0 && (
                <div className="flex justify-between text-muted-foreground pl-2">
                  <span>Serviço ATMOS</span><span className="tabular-nums">{formatBRL(atmosRevenue)}</span>
                </div>
              )}
              {accTotals.atmosRevenue > 0 && (
                <div className="flex justify-between text-muted-foreground pl-2">
                  <span>Hospedagem via ATMOS</span><span className="tabular-nums">{formatBRL(accTotals.atmosRevenue)}</span>
                </div>
              )}
              {discountValue > 0 && (
                <div className="flex justify-between text-destructive">
                  <span>− Desconto{discountPercent > 0 ? ` (${discountPercent}%)` : ""}</span>
                  <span className="tabular-nums">− {formatBRL(discountValue)}</span>
                </div>
              )}
              <div className="flex justify-between font-medium border-t border-border pt-1">
                <span>= Receita líquida</span>
                <span className="tabular-nums">{formatBRL(netRevenue)}</span>
              </div>

            {/* Costs */}
            <div className="border-t border-border mt-2 pt-2 space-y-1">
              <p className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wide">Custos</p>
              {(() => {
                const costsByCategory: Record<string, number> = {};
                profitAnalysis.perItem.forEach(p => {
                  if (p.cost > 0) costsByCategory[p.cell.category] = moneySum(costsByCategory[p.cell.category] || 0, p.cost);
                });
                const countedItems = profitAnalysis.perItem.map(p => p.cell);
                const itemsWithZeroCost = countedItems.filter(c => getEffectiveCost(c) === 0 && c.value > 0);
                const itemsWithCostNoSale = countedItems.filter(c => getEffectiveCost(c) > 0 && c.value === 0);
                return (
                  <>
                    {Object.keys(costsByCategory).filter(cat => (costsByCategory[cat] || 0) > 0).map(cat => (
                      <div key={cat} className="flex justify-between text-xs text-destructive">
                        <span className="flex items-center gap-1.5">
                          <span className={`w-2 h-2 rounded-full ${CATEGORY_COLORS[cat] || "bg-muted-foreground"}`} />
                          {cat}
                        </span>
                        <span className="tabular-nums">− {formatBRL((costsByCategory[cat]))}</span>
                      </div>
                    ))}
                    {accTotals.atmosCost > 0 && (
                      <div className="flex justify-between text-destructive text-xs">
                        <span>Hospedagem via ATMOS</span>
                        <span className="tabular-nums">− {formatBRL(accTotals.atmosCost)}</span>
                      </div>
                    )}
                    {atmosInternalCosts > 0 && (
                      <div className="flex justify-between text-destructive text-xs">
                        <span>Custos internos do Serviço ATMOS</span>
                        <span className="tabular-nums">− {formatBRL(atmosInternalCosts)}</span>
                      </div>
                    )}
                    {totalCosts > 0 && (
                      <div className="flex justify-between text-destructive text-xs">
                        <span>Custos operacionais</span>
                        <span className="tabular-nums">− {formatBRL(totalCosts)}</span>
                      </div>
                    )}
                    <div className="flex justify-between text-xs font-medium">
                      <span>Total de custos</span>
                      <span className="tabular-nums text-destructive">− {formatBRL(dreCosts)}</span>
                    </div>
                    <div className="flex justify-between text-xs text-muted-foreground">
                      <span>Taxas de pagamento</span>
                      <span className="tabular-nums">{paymentFees > 0 ? `− ${formatBRL(paymentFees)}` : "—"}</span>
                    </div>
                    {(feeInfo.missingRates > 0 || feeInfo.undefinedPayer > 0) && (
                      <div className="mt-1.5 p-2 rounded-md bg-amber-50 border border-amber-200 text-amber-800 text-[11px] space-y-0.5">
                        {feeInfo.missingRates > 0 && (
                          <div className="flex items-start gap-1.5"><AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                            <span>{feeInfo.missingRates} {feeInfo.missingRates === 1 ? "parcela com taxa" : "parcelas com taxa"} a verificar (sem taxa cadastrada para esse nº de parcelas em Configurações → Formas de pagamento) — contada como zero.</span></div>
                        )}
                        {feeInfo.undefinedPayer > 0 && (
                          <div className="flex items-start gap-1.5"><AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                            <span>{feeInfo.undefinedPayer} {feeInfo.undefinedPayer === 1 ? "parcela" : "parcelas"} sem definir quem paga a taxa — contada como custo da ATMOS até definir.</span></div>
                        )}
                      </div>
                    )}

                    {priceOnRequestLines.length > 0 && (
                      <div className="mt-1.5 p-2 rounded-md bg-amber-50 border border-amber-200 text-amber-800 text-[11px] space-y-1">
                        <div className="flex items-center gap-1.5 font-medium">
                          <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                          <span>{priceOnRequestLines.length} {priceOnRequestLines.length === 1 ? "item com preço sob consulta" : "itens com preço sob consulta"} — informe o valor real antes de enviar:</span>
                        </div>
                        <ul className="list-disc list-inside pl-1 space-y-0.5">
                          {priceOnRequestLines.map((c) => <li key={c._uid}>{itemPlace(c)} — {c.item_name || c.category}</li>)}
                        </ul>
                      </div>
                    )}
                    {toVerifyLines.length > 0 && (
                      <div className="mt-1.5 p-2 rounded-md bg-amber-50 border border-amber-200 text-amber-800 text-[11px] space-y-1">
                        <div className="flex items-center gap-1.5 font-medium">
                          <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                          <span>{toVerifyLines.length} {toVerifyLines.length === 1 ? "item usa" : "itens usam"} cadastro "A verificar" (incompleto) — confira valores e fornecedor:</span>
                        </div>
                        <ul className="list-disc list-inside pl-1 space-y-0.5">
                          {toVerifyLines.map((c) => <li key={c._uid}>{itemPlace(c)} — {c.item_name || c.category}{lineVariation(c) ? ` (${lineVariation(c)?.name})` : ""}</li>)}
                        </ul>
                      </div>
                    )}
                    {minGroupLines.length > 0 && (
                      <div className="mt-1.5 p-2 rounded-md bg-amber-50 border border-amber-200 text-amber-800 text-[11px] space-y-1">
                        <div className="flex items-center gap-1.5 font-medium">
                          <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                          <span>{minGroupLines.length} {minGroupLines.length === 1 ? "opção exige" : "opções exigem"} grupo maior que o desta proposta ({numPeople} {numPeople === 1 ? "pessoa" : "pessoas"}):</span>
                        </div>
                        <ul className="list-disc list-inside pl-1 space-y-0.5">
                          {minGroupLines.map((c) => <li key={c._uid}>{itemPlace(c)} — {c.item_name || c.category} ({lineVariation(c)?.name}: mínimo {lineVariation(c)?.minGroup})</li>)}
                        </ul>
                      </div>
                    )}
                    {itemsWithZeroCost.length > 0 && (
                      <div className="mt-1.5 p-2 rounded-md bg-amber-50 border border-amber-200 text-amber-800 text-[11px] space-y-1">
                        <div className="flex items-center gap-1.5 font-medium">
                          <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                          <span>{itemsWithZeroCost.length} {itemsWithZeroCost.length === 1 ? "item" : "itens"} sem custo cadastrado — lucro pode estar superestimado:</span>
                        </div>
                        <ul className="list-disc list-inside pl-1 space-y-0.5">
                          {itemsWithZeroCost.map((c, idx) => (
                            <li key={idx}>{itemPlace(c)} — {c.item_name || c.category}</li>
                          ))}
                        </ul>
                      </div>
                    )}
                    {itemsCostAboveSale.length > 0 && (
                      <div className="mt-1.5 p-2 rounded-md bg-amber-50 border border-amber-200 text-amber-800 text-[11px] space-y-1">
                        <div className="flex items-center gap-1.5 font-medium">
                          <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                          <span>{itemsCostAboveSale.length} {itemsCostAboveSale.length === 1 ? "item" : "itens"} com custo maior que a venda:</span>
                        </div>
                        <ul className="list-disc list-inside pl-1 space-y-0.5">
                          {itemsCostAboveSale.map((p, idx) => (
                            <li key={idx}>{itemPlace(p.cell)} — {p.cell.item_name || p.cell.category} (custo {formatBRL(p.cost)} × venda {formatBRL(p.revenue)})</li>
                          ))}
                        </ul>
                      </div>
                    )}
                    {itemsWithCostNoSale.length > 0 && (
                      <div className="mt-1.5 p-2 rounded-md bg-amber-50 border border-amber-200 text-amber-800 text-[11px] space-y-1">
                        <div className="flex items-center gap-1.5 font-medium">
                          <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                          <span>{itemsWithCostNoSale.length} {itemsWithCostNoSale.length === 1 ? "item" : "itens"} com custo mas sem valor de venda — podem inflar os custos:</span>
                        </div>
                        <ul className="list-disc list-inside pl-1 space-y-0.5">
                          {itemsWithCostNoSale.map((c, idx) => (
                            <li key={idx}>{itemPlace(c)} — {c.item_name || c.category} (custo: {formatBRL(lineTotal(getEffectiveCost(c), c.qty))})</li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </>
                );
              })()}
            </div>

            {/* Commission revenue */}
            {supplierCommissions > 0 && (
              <div className="border-t border-border mt-2 pt-2 space-y-1">
                {profitAnalysis.totalCommission > 0 && (
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">+ Comissões de fornecedores (itens)</span>
                    <span className="tabular-nums text-green-600">+ {formatBRL(profitAnalysis.totalCommission)}</span>
                  </div>
                )}
                {moneySum(accTotals.atmosCommission, accTotals.hospedagemCommission) > 0 && (
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">+ Comissões de hospedagem</span>
                    <span className="tabular-nums text-green-600">+ {formatBRL(moneySum(accTotals.atmosCommission, accTotals.hospedagemCommission))}</span>
                  </div>
                )}
              </div>
            )}

            <div className="flex justify-between font-medium text-xs border-t border-border mt-2 pt-2">
              <span>= Lucro antes da comissão</span>
              <span className="tabular-nums">{formatBRL(profitBeforeSeller)}</span>
            </div>
            {/* Decisão #32: comissão do vendedor também na proposta B2C (o servidor já calculava para os dois). */}
            <div className="flex items-center justify-between gap-2 text-xs">
              <Label htmlFor="seller-commission" className="text-xs text-muted-foreground">Comissão do vendedor (%)</Label>
              <Input id="seller-commission" className="h-7 w-20 text-xs tabular-nums text-right" type="number" step="0.1" min={0} max={100} value={partnerCommission || ""} onChange={(e) => setPartnerCommission(parseFloat(e.target.value) || 0)} />
            </div>
            {(partnerCommission > 0 || commissionValue > 0) && (
              <div className="flex justify-between text-destructive text-xs">
                <span>− Comissão do vendedor ({partnerCommission}%{isV2 ? " do lucro antes da comissão" : " do total cobrado — regra antiga"})</span>
                <span className="tabular-nums">− {formatBRL(commissionValue)}</span>
              </div>
            )}
            {isV2 && partnerCommission > 0 && profitBeforeSeller <= 0 && (
              <p className="text-[11px] text-muted-foreground">Sem lucro antes da comissão, a comissão do vendedor fica zero.</p>
            )}

            {/* Final profit */}
            <div className={`flex justify-between font-bold text-sm pt-2 mt-2 border-t-2 border-border ${grossProfit >= 0 ? "text-green-600" : "text-destructive"}`}>
              <span>Lucro ATMOS</span>
              <span className="tabular-nums">{formatBRL(grossProfit)} ({margin.toFixed(1).replace(".", ",")}% da {isV2 ? "receita líquida" : "receita total"})</span>
            </div>
            {taxValue > 0 && (
              <div className="space-y-0.5 text-[11px] text-muted-foreground pt-1">
                <div className="flex justify-between"><span>Imposto {taxPercent}% por dentro (cobrado do cliente)</span><span className="tabular-nums">+ {formatBRL(taxValue)}</span></div>
                <div className="flex justify-between"><span>Imposto a recolher</span><span className="tabular-nums">− {formatBRL(taxValue)}</span></div>
              </div>
            )}
            {minProfitPercent != null && totalRevenue > 0 && margin < minProfitPercent && (
              <div className="flex items-start gap-2 mt-2 p-2 rounded-md bg-amber-50 border border-amber-200 text-amber-800 text-xs">
                <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                <span>Lucro abaixo do mínimo de {minProfitPercent}% (Configurações → Financeiro → Parâmetros da proposta). Ajuste o Serviço ATMOS ou os custos.</span>
              </div>
            )}
            {directLodgingRevenue > 0 && (
              <div className="flex justify-between text-[11px] text-muted-foreground border-t border-dashed border-border mt-2 pt-1.5">
                <span>Hospedagem paga direto ao hotel (informativo; só a comissão entra)</span>
                <span className="tabular-nums">{formatBRL(directLodgingRevenue)}</span>
              </div>
            )}
          </div>

          {/* Item breakdown — grouped by category */}
          {(() => {
            const itemsWithProfit = profitAnalysis.perItem.filter(p => p.profit > 0);
            const itemsNoRevenue = profitAnalysis.perItem.filter(p => p.profit <= 0 && (p.cell.item_name || p.cell.category));

            type GroupedCat = { items: typeof itemsWithProfit; rev: number; cost: number; comm: number; profit: number };
            const groupByCategory = (items: typeof itemsWithProfit) => {
              const map = new Map<string, GroupedCat>();
              for (const p of items) {
                const cat = p.cell.category || "Outros";
                const g = map.get(cat) || { items: [], rev: 0, cost: 0, comm: 0, profit: 0 };
                g.items.push(p);
                g.rev += p.revenue;
                g.cost += p.cost;
                g.comm += p.commission;
                g.profit += p.profit;
                map.set(cat, g);
              }
              return Array.from(map.entries()).sort((a, b) => b[1].rev - a[1].rev);
            };

            const renderCategoryGroup = (groups: ReturnType<typeof groupByCategory>, showRevenue: boolean) => (
              <div className="mt-2 space-y-1 text-[11px] max-h-72 overflow-y-auto">
                {groups.map(([cat, g]) => (
                  <Collapsible key={cat}>
                    <CollapsibleTrigger className="w-full">
                      {showRevenue ? (
                        <div className="grid grid-cols-[1fr_minmax(56px,auto)_minmax(56px,auto)_minmax(56px,auto)_minmax(56px,auto)] gap-x-2 py-1 px-1 rounded hover:bg-muted/50 font-medium">
                          <span className="truncate flex items-center gap-1.5 text-left">
                            <ChevronRight className="h-3 w-3 shrink-0 transition-transform [[data-state=open]>&]:rotate-90" />
                            <span className={`w-2 h-2 rounded-full shrink-0 ${CATEGORY_COLORS[cat] || "bg-muted-foreground"}`} />
                            {cat} <span className="text-muted-foreground font-normal">({g.items.length})</span>
                          </span>
                          <span className="tabular-nums text-right whitespace-nowrap">{formatBRL(g.rev)}</span>
                          <span className="tabular-nums text-right whitespace-nowrap">{formatBRL(g.cost)}</span>
                          <span className="tabular-nums text-right whitespace-nowrap">{g.comm > 0 ? `${formatBRL(g.comm)}` : "—"}</span>
                          <span className={`tabular-nums text-right whitespace-nowrap ${g.profit >= 0 ? "text-green-600" : "text-destructive"}`}>{formatBRL(g.profit)}</span>
                        </div>
                      ) : (
                        <div className="grid grid-cols-[1fr_minmax(56px,auto)_minmax(56px,auto)] gap-x-2 py-1 px-1 rounded hover:bg-muted/50 font-medium">
                          <span className="truncate flex items-center gap-1.5 text-left">
                            <ChevronRight className="h-3 w-3 shrink-0 transition-transform [[data-state=open]>&]:rotate-90" />
                            <span className={`w-2 h-2 rounded-full shrink-0 ${CATEGORY_COLORS[cat] || "bg-muted-foreground"}`} />
                            {cat} <span className="text-muted-foreground font-normal">({g.items.length})</span>
                          </span>
                          <span className="tabular-nums text-right whitespace-nowrap">{formatBRL(g.cost)}</span>
                          <span className="tabular-nums text-right whitespace-nowrap">{g.comm > 0 ? `${formatBRL(g.comm)}` : "—"}</span>
                        </div>
                      )}
                    </CollapsibleTrigger>
                    <CollapsibleContent>
                      <div className="pl-6 space-y-0.5 pb-1">
                        {g.items
                          .sort((a, b) => a.cell.day_number - b.cell.day_number)
                          .map((p, i) =>
                            showRevenue ? (
                              <div key={i} className="grid grid-cols-[1fr_minmax(56px,auto)_minmax(56px,auto)_minmax(56px,auto)_minmax(56px,auto)] gap-x-2 py-0.5 text-muted-foreground">
                                <span className="truncate">
                                  D{p.cell.day_number} {p.cell.item_name || p.cell.category}
                                  {p.cell.qty > 1 && <span className="ml-0.5">×{p.cell.qty}</span>}
                                </span>
                                <span className="tabular-nums text-right whitespace-nowrap">{formatBRL(p.revenue)}</span>
                                <span className="tabular-nums text-right whitespace-nowrap">{formatBRL(p.cost)}</span>
                                <span className="tabular-nums text-right whitespace-nowrap">{p.commission > 0 ? `${formatBRL(p.commission)}` : "—"}</span>
                                <span className="tabular-nums text-right whitespace-nowrap">{formatBRL(p.profit)}</span>
                              </div>
                            ) : (
                              <div key={i} className="grid grid-cols-[1fr_minmax(56px,auto)_minmax(56px,auto)] gap-x-2 py-0.5 text-muted-foreground">
                                <span className="truncate flex items-center gap-1">
                                  D{p.cell.day_number} {p.cell.item_name || p.cell.category}
                                  {p.cell.qty > 1 && <span className="ml-0.5">×{p.cell.qty}</span>}
                                  {p.cost === 0 && p.cell.value > 0 && (
                                    <TooltipProvider><Tooltip><TooltipTrigger asChild><AlertTriangle className="h-3 w-3 text-amber-500 shrink-0" /></TooltipTrigger><TooltipContent><p className="text-xs">Custo não cadastrado</p></TooltipContent></Tooltip></TooltipProvider>
                                  )}
                                </span>
                                <span className="tabular-nums text-right whitespace-nowrap">{formatBRL(p.cost)}</span>
                                <span className="tabular-nums text-right whitespace-nowrap">{p.commission > 0 ? `${formatBRL(p.commission)}` : "—"}</span>
                              </div>
                            )
                          )}
                      </div>
                    </CollapsibleContent>
                  </Collapsible>
                ))}
              </div>
            );

            const profitGroups = groupByCategory(itemsWithProfit);
            const noRevenueGroups = groupByCategory(itemsNoRevenue);

            return (
              <>
                {profitGroups.length > 0 && (
                  <Collapsible>
                    <CollapsibleTrigger className="text-xs text-primary hover:underline flex items-center gap-1 mt-2">
                      <ChevronRight className="h-3 w-3 transition-transform [[data-state=open]>&]:rotate-90" />
                      Itens com lucro ({itemsWithProfit.length})
                    </CollapsibleTrigger>
                    <CollapsibleContent>
                      <div className="grid grid-cols-[1fr_minmax(56px,auto)_minmax(56px,auto)_minmax(56px,auto)_minmax(56px,auto)] gap-x-2 text-[10px] font-semibold text-muted-foreground uppercase tracking-wide pb-1 border-b border-border mt-2">
                        <span>Categoria</span>
                        <span className="text-right">Venda</span>
                        <span className="text-right">Custo</span>
                        <span className="text-right">Comissão</span>
                        <span className="text-right">Lucro</span>
                      </div>
                      {renderCategoryGroup(profitGroups, true)}
                    </CollapsibleContent>
                  </Collapsible>
                )}

                {noRevenueGroups.length > 0 && (
                  <Collapsible>
                    <CollapsibleTrigger className="text-xs text-muted-foreground hover:underline flex items-center gap-1 mt-1">
                      <ChevronRight className="h-3 w-3 transition-transform [[data-state=open]>&]:rotate-90" />
                      Itens sem receita ({itemsNoRevenue.length})
                    </CollapsibleTrigger>
                    <CollapsibleContent>
                      <p className="text-[11px] text-muted-foreground mt-1">Itens cuja venda não cobre o custo (lucro zero ou negativo na linha): cortesias, itens inclusos sem preço ou custo maior que a venda. O custo deles já está nos Custos acima.</p>
                      <div className="grid grid-cols-[1fr_minmax(56px,auto)_minmax(56px,auto)] gap-x-2 text-[10px] font-semibold text-muted-foreground uppercase tracking-wide pb-1 border-b border-border mt-2">
                        <span>Categoria</span>
                        <span className="text-right">Custo</span>
                        <span className="text-right">Comissão</span>
                      </div>
                      {renderCategoryGroup(noRevenueGroups, false)}
                    </CollapsibleContent>
                  </Collapsible>
                )}
              </>
            );
          })()}
        </div>
      </div>
    );
  };

  const handleDialogClose = (nextOpen: boolean) => {
    if (!nextOpen && isDirty) {
      setShowExitConfirm(true);
      return;
    }
    onOpenChange(nextOpen);
  };

  const lifecycleFields = (
    <>
      <div className="space-y-1.5">
        <Label className="text-xs">Status</Label>
        <Select value={status} onValueChange={setStatus}>
          <SelectTrigger className="h-8 text-sm"><SelectValue /></SelectTrigger>
          <SelectContent>
            {statusOptions.map((s) => <SelectItem key={s.value} value={s.value}>{s.label}</SelectItem>)}
          </SelectContent>
        </Select>
      </div>
      <div className="space-y-1.5">
        <Label className="text-xs">Contrato</Label>
        <Select value={contractStatus || "none"} onValueChange={(v) => setContractStatus(v === "none" ? null : v)}>
          <SelectTrigger className="h-8 text-sm"><SelectValue /></SelectTrigger>
          <SelectContent>
            {contractStatusOptions.map((s) => <SelectItem key={s.value} value={s.value}>{s.label}</SelectItem>)}
            {contractStatus === "cancelled" && <SelectItem value="cancelled">Viagem cancelada</SelectItem>}
          </SelectContent>
        </Select>
      </div>
      <div className="space-y-1.5">
        <Label className="text-xs">Pagamento</Label>
        <Select value={paymentStatus || "none"} onValueChange={(v) => setPaymentStatus(v === "none" ? null : v)}>
          <SelectTrigger className="h-8 text-sm"><SelectValue /></SelectTrigger>
          <SelectContent>
            {paymentStatusOptions.map((s) => <SelectItem key={s.value} value={s.value}>{s.label}</SelectItem>)}
          </SelectContent>
        </Select>
      </div>
    </>
  );

  return (
    <Dialog open={open} onOpenChange={handleDialogClose}>
      <DialogContent showCloseButton={false} aria-describedby={undefined} data-proposal-editor
        className="w-[calc(100vw-2rem)] max-w-[1200px] h-[90dvh] max-h-[90dvh] min-h-0 flex flex-col gap-0 p-0 sm:rounded-[2rem] overflow-hidden shadow-2xl border-none">
        <div data-proposal-header className="relative shrink-0 bg-background border-b border-border/50 px-4 md:px-8 py-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <Button type="button" variant="outline" size="sm" aria-label="Voltar para propostas" onClick={() => handleDialogClose(false)}>
              <ArrowLeft className="mr-1.5 h-4 w-4" /> Voltar
            </Button>
            <DialogTitle className="font-black uppercase tracking-widest text-sm md:text-lg">{proposalId ? "Editar Proposta" : "Nova Proposta"}</DialogTitle>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {prospectId && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="gap-1.5 text-xs"
                onClick={async () => {
                  setWishlistSheetOpen(true);
                  if (wishlistData) return;
                  setWishlistLoading(true);
                  const { data: prosp } = await db.from("prospects").select("email").eq("id", prospectId).maybeSingle();
                  if (prosp?.email) {
                    const { data: qr } = await db.from("quote_requests").select("*").eq("user_email", prosp.email).order("created_at", { ascending: false }).limit(1).maybeSingle();
                    setWishlistData(qr || null);
                  } else {
                    setWishlistData(null);
                  }
                  setWishlistLoading(false);
                }}
              >
              <Heart className="h-3.5 w-3.5" />
                Ver Wishlist
              </Button>
            )}
            {proposalId && shareToken && (() => {
              const linkKey = savedSlug || shareToken;
              return (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="gap-1.5 text-xs"
                  onClick={() => window.open(`/proposta/${linkKey}?edit=1`, "_blank")}
                >
                  <Eye className="h-3.5 w-3.5" />
                  Editar Proposta Visual
                </Button>
              );
            })()}
            {proposalId && feedbackMessages.length > 0 && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="gap-1.5 text-xs"
                onClick={() => setFeedbackSheetOpen(true)}
              >
                <MessageSquare className="h-3.5 w-3.5" />
                Ajustes/Dúvidas
                <Badge variant="destructive" className="ml-1 h-5 min-w-[20px] px-1 text-[10px] flex items-center justify-center leading-none">{feedbackMessages.filter((f: any) => !f.is_resolved).length}</Badge>
              </Button>
            )}
          </div>
        </div>
        {/* Relative positioning contains Radix's absolute native controls inside this
            scroller instead of allowing them to expand/scroll the dialog itself. */}
        <div data-proposal-scroll className="relative min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 md:px-8 py-6 bg-stone-50">
        <form id={proposalFormId} ref={proposalFormRef} className="space-y-5" onChangeCapture={() => setIsDirty(true)} onSubmit={(e) => { e.preventDefault(); if (approvingWithPending) { setPendingValidationConfirm(true); return; } saveMutation.mutate(); }}>

          {contentLocked && (
            <div className="space-y-4 bg-white p-6 md:p-8 rounded-[2rem] shadow-sm border border-amber-300" data-proposal-locked>
              <div role="note" className="text-sm text-foreground">
                <p className="font-bold">{loadedLifecycle?.contract === "cancelled" ? "Viagem cancelada" : "Contrato assinado"}: o conteúdo desta proposta não muda mais.</p>
                <p className="text-muted-foreground">
                  Você pode mudar o status e o pagamento abaixo. Um extra ou item cancelado entra como lançamento novo no projeto (Financeiro → Projetos). Para refazer a proposta, duplique-a na lista.
                </p>
              </div>
              <div className="grid grid-cols-2 md:grid-cols-3 gap-5">{lifecycleFields}</div>
            </div>
          )}
          <fieldset disabled={contentLocked} className="contents">
          {/* ── Section 1: Dados Gerais ─────────────────────────── */}
          <div className="space-y-4 bg-white p-6 md:p-8 rounded-[2rem] shadow-sm border border-black/[0.04]">
            <h3 className="text-xs font-black text-foreground/80 uppercase tracking-widest mb-2">Dados Gerais</h3>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-5">
              <div className="space-y-1.5 col-span-2 md:col-span-1">
                <Label htmlFor={`${proposalFormId}-title`} className="text-xs">Título *</Label>
                <Input id={`${proposalFormId}-title`} className="h-8 text-sm" value={title} onChange={(e) => setTitle(e.target.value)} required />
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs">Prospect</Label>
                <ProspectCombobox prospects={prospects} value={prospectId}
                  onChange={id => { setProspectId(id); setIsDirty(true); }} />
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs">Vendedor</Label>
                <Popover>
                  <PopoverTrigger asChild>
                    <Button variant="outline" role="combobox" className="h-8 text-sm w-full justify-between font-normal">
                      {sellerId ? sellers.find(s => s.id === sellerId)?.name ?? "Selecionar..." : "Nenhum"}
                      <ChevronsUpDown className="ml-2 h-3.5 w-3.5 shrink-0 opacity-50" />
                    </Button>
                  </PopoverTrigger>
                  <PopoverContent className="w-[240px] p-0 max-h-[320px]" align="start" onWheel={(e) => e.stopPropagation()}>
                    <Command>
                      <CommandInput placeholder="Buscar vendedor..." className="h-8 text-sm" />
                      <CommandList className="max-h-[250px]">
                        <CommandEmpty>Nenhum encontrado.</CommandEmpty>
                        <CommandGroup>
                          <CommandItem value="__none__" onSelect={() => setSellerId(null)}>
                            <Check className={cn("mr-2 h-3.5 w-3.5", !sellerId ? "opacity-100" : "opacity-0")} />
                            Nenhum
                          </CommandItem>
                          {sellers.map((s) => (
                            <CommandItem key={s.id} value={s.name} onSelect={() => setSellerId(s.id)}>
                              <Check className={cn("mr-2 h-3.5 w-3.5", sellerId === s.id ? "opacity-100" : "opacity-0")} />
                              {s.name}
                            </CommandItem>
                          ))}
                        </CommandGroup>
                      </CommandList>
                    </Command>
                  </PopoverContent>
                </Popover>
              </div>
              {!contentLocked && lifecycleFields}
              <div className="space-y-1.5">
                <Label className="text-xs">Válida até</Label>
                <DatePicker size="sm" value={validUntil} onChange={setValidUntil} />
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs">Idioma</Label>
                <Select value={language} onValueChange={setLanguage}>
                  <SelectTrigger className="h-8 text-sm"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="pt">Português</SelectItem>
                    <SelectItem value="en">English</SelectItem>
                    <SelectItem value="es">Español</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
          </div>

          </fieldset>
          {/* Share link — use slug if available */}
          {shareToken && (() => {
            const linkKey = savedSlug || shareToken;
            const fullLink = `${window.location.origin}/proposta/${linkKey}`;
            const client = prospects.find((p: any) => p.id === prospectId) as any;
            const clientPhone = whatsappNumber(client?.phone);
            const firstName = String(client?.name ?? "").trim().split(/\s+/)[0] || "";
            // Texto provisório (decisão #34); a Lina aprova o final.
            const waText = `Olá${firstName ? `, ${firstName}` : ""}! Sua proposta da ATMOS está pronta: ${fullLink}`;
            const togglePublish = async () => {
              if (!proposalId) return;
              setPublishing(true);
              try {
                const { data, error } = await (supabase as any).from("proposals")
                  .update({ published_at: publishedAt ? null : new Date().toISOString() })
                  .eq("id", proposalId).select("published_at, status, finance_version").single();
                if (error || !data) throw error ?? new Error("sem resposta");
                setPublishedAt(data.published_at);
                if (data.status) { setStatus(data.status); setLoadedLifecycle(prev => prev ? { ...prev, status: data.status } : prev); }
                if (data.finance_version != null) setFinanceVersion(Number(data.finance_version));
                toast({ title: data.published_at ? "Proposta publicada" : "Proposta recolhida", description: data.published_at ? "O cliente já pode abrir o link. Status: Em negociação." : "O link deixou de abrir para o cliente." });
              } catch (e) {
                toast({ title: "Não foi possível publicar", description: "A alteração não foi salva. Tente novamente.", variant: "destructive" });
              } finally { setPublishing(false); }
            };
            return (
              <div className="flex flex-wrap items-center gap-2 bg-muted/50 rounded-lg px-3 py-2">
                <Badge variant={publishedAt ? "default" : "secondary"} className="text-xs">{publishedAt ? "Publicada" : "Não publicada"}</Badge>
                <Button type="button" size="sm" variant="outline" className="h-7 px-2 text-xs" disabled={publishing || !proposalId} onClick={togglePublish}>
                  {publishing ? "..." : publishedAt ? "Recolher" : "Publicar proposta"}
                </Button>
                {publishedAt && (
                  <span className="text-[11px] text-muted-foreground" data-proposal-opened>
                    {proposalOpen ? `Aberta pelo cliente ${proposalOpen.open_count}× · última em ${new Date(proposalOpen.last_opened_at).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" })}` : "Ainda não aberta pelo cliente"}
                  </span>
                )}
                {publishedAt && (
                  <Button type="button" size="sm" variant="outline" className="h-7 px-2 text-xs" disabled={!clientPhone}
                    title={clientPhone ? "Abre a conversa do cliente com a mensagem e o link prontos" : "O cliente não tem telefone no cadastro"}
                    onClick={() => window.open(`https://wa.me/${clientPhone}?text=${encodeURIComponent(waText)}`, "_blank")}>
                    <MessageSquare className="h-3.5 w-3.5 mr-1" />Enviar pelo WhatsApp
                  </Button>
                )}
                <span className="text-xs text-muted-foreground truncate flex-1">{fullLink}</span>
                <Button type="button" size="sm" variant="ghost" className="h-7 px-2" onClick={() => {
                  navigator.clipboard.writeText(fullLink);
                  setCopied(true);
                  setTimeout(() => setCopied(false), 2000);
                }}>
                  {copied ? <Check className="h-3.5 w-3.5 text-green-600" /> : <Copy className="h-3.5 w-3.5" />}
                </Button>
                <Button type="button" size="sm" variant="ghost" className="h-7 px-2" asChild>
                  <a href={`/proposta/${linkKey}`} target="_blank" rel="noopener noreferrer">
                    <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                </Button>
              </div>
            );
          })()}

          {/* Decisão #61: dados do contratante e prévia do contrato (modelo provisório). */}
          {proposalId && (
            <ContractPreviewPanel
              proposalId={proposalId}
              input={{
                segment, title, startDate, endDate, numPeople, total: totalCharged, perPayer: pricePerPerson, validUntil,
                days: Array.from(new Set(grid.filter((g) => g.day_number > 0).map((g) => g.day_number))).sort((a, b) => a - b)
                  .map((d) => ({ day: d, items: grid.filter((g) => g.day_number === d && g.item_name).map((g) => g.item_name) })),
                lodging: proposalAccommodations.filter((a) => a.is_selected !== false).map((a) => `${a.product_name} (${a.num_nights} ${a.num_nights === 1 ? "noite" : "noites"})`),
                included: [],
                notIncluded: proposalTexts.not_included || textDefaults.find((t) => t.key === "not_included")?.text || "",
                installments: paymentTerms.map((i) => ({ label: i.label, percent: i.percent })),
              }}
            />
          )}

          {/* Decisão #38: participantes da viagem confirmada (fichas). */}
          {proposalId && loadedLifecycle?.contract === "signed" && (
            <TripParticipantsPanel proposalId={proposalId} slots={numPeople} startDate={startDate || null} />
          )}

          <fieldset disabled={contentLocked} className="contents">
          {/* Textos da proposta (decisão #36): vazio = texto padrão de Configurações; a troca vale só para esta proposta. */}
          {textDefaults.length > 0 && (
            <details className="bg-white p-5 rounded-[2rem] shadow-sm border border-black/[0.04]">
              <summary className="cursor-pointer text-xs font-black text-foreground/80 uppercase tracking-widest">
                Textos da proposta{Object.values(proposalTexts).some(v => v?.trim()) ? " (com textos próprios)" : " (padrão)"}
              </summary>
              <div className="mt-4 space-y-3">
                {textDefaults.map(d => (
                  <label key={d.key} className="block space-y-1">
                    <span className="text-[11px] font-semibold text-muted-foreground">{d.label}</span>
                    <Textarea rows={2} className="text-sm" placeholder={d.text} value={proposalTexts[d.key] ?? ""}
                      onChange={(e) => { setProposalTexts(prev => ({ ...prev, [d.key]: e.target.value })); setTextsDirty(true); setIsDirty(true); }} />
                  </label>
                ))}
                <p className="text-[10px] text-muted-foreground">Deixe em branco para usar o texto padrão (mostrado em cinza).</p>
              </div>
            </details>
          )}

          {/* Incluso da proposta (decisão #46): cards do bloco "Incluso." da página do cliente. */}
          <details className="bg-white p-5 rounded-[2rem] shadow-sm border border-black/[0.04]">
            <summary className="cursor-pointer text-xs font-black text-foreground/80 uppercase tracking-widest">Incluso da proposta (cards)</summary>
            <div className="mt-4"><IncludedCardsEditor proposalId={proposalId ?? null} /></div>
          </details>

          {/* ── Section 2: Configuração do Roteiro ─────────────── */}
          <div className="space-y-4 bg-white p-6 md:p-8 rounded-[2rem] shadow-sm border border-black/[0.04]">
            <h3 className="text-xs font-black text-foreground/80 uppercase tracking-widest mb-2">Configuração do Roteiro</h3>

            {/* Itinerary type toggle */}
            <div className="flex items-center gap-2 p-3 border border-border rounded-lg bg-muted/20">
              <Route className="h-4 w-4 text-muted-foreground shrink-0" />
              <div className="flex gap-1 border border-border rounded-md p-0.5">
                <button
                  type="button"
                  className={`px-3 py-1 rounded text-xs font-medium transition-colors ${itineraryType === "personalizado" ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground"}`}
                  onClick={() => { setItineraryType("personalizado"); setSelectedItineraryId(null); }}
                >
                  Personalizado
                </button>
                <button
                  type="button"
                  className={`px-3 py-1 rounded text-xs font-medium transition-colors ${itineraryType === "pronto" ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground"}`}
                  onClick={() => setItineraryType("pronto")}
                >
                  Roteiro Pronto
                </button>
              </div>

              {itineraryType === "pronto" && (
                <Select
                  value={selectedItineraryId || "none"}
                  onValueChange={(v) => { if (v !== "none") applyReadyItinerary(v); }}
                >
                  <SelectTrigger className="h-8 text-sm w-[260px]">
                    <SelectValue placeholder="Selecionar roteiro..." />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none" disabled>Selecionar roteiro...</SelectItem>
                    {readyItineraries.map((it: any) => (
                      <SelectItem key={it.id} value={it.id}>{it.name}{it.is_active === false ? " (inativo)" : ""}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            </div>

            <div className="grid grid-cols-2 md:grid-cols-6 gap-5 pt-2">
              <div className="space-y-1.5">
                <Label className="text-xs">Nº Total Grupo</Label>
                <Input className="h-8 text-sm" type="number" min={1} value={numPeople === 0 ? "" : numPeople} onChange={(e) => { const v = e.target.value; if (v === "") { setNumPeople(0); return; } const n = parseInt(v); if (!isNaN(n) && n >= 0) setNumPeople(n); }} onBlur={() => { if (numPeople < 1) setNumPeople(1); }} />
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs">Nº Cortesias</Label>
                <Input className="h-8 text-sm" type="number" min={0} max={numPeople - 1} value={numCourtesies} onChange={(e) => { const v = e.target.value; if (v === "") { setNumCourtesies('' as any); return; } const n = parseInt(v); if (!isNaN(n) && n >= 0) setNumCourtesies(Math.min(n, numPeople - 1)); }} onBlur={() => { if (numCourtesies === '' as any || numCourtesies < 0) setNumCourtesies(0); }} />
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs">Nº Pagantes</Label>
                <Input className="h-8 text-sm tabular-nums bg-muted" type="number" value={numPaying} readOnly />
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs">Duração</Label>
                {(() => {
                  const days = tripDaysFor(startDate, endDate);
                  return days ? (
                    <p className="h-8 flex items-center text-sm tabular-nums" data-testid="trip-duration">
                      {days - 1} {days - 1 === 1 ? "noite" : "noites"} | {days} dias
                    </p>
                  ) : (
                    <p className="text-[11px] leading-tight text-amber-700" data-testid="trip-duration">
                      {numDays} {numDays === 1 ? "dia" : "dias"} · defina início e fim para gerar os dias
                    </p>
                  );
                })()}
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs">Início da viagem</Label>
                <DatePicker size="sm" value={startDate} onChange={(v) => changeTripDates(v, endDate)} defaultMonth={format(new Date(), "yyyy-MM-dd")} />
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs">Fim da viagem</Label>
                {(() => {
                  const startParsed = startDate ? parse(startDate, "yyyy-MM-dd", new Date()) : undefined;
                  const endParsed = endDate ? parse(endDate, "yyyy-MM-dd", new Date()) : undefined;
                  const validStart = startParsed && isValid(startParsed) ? startParsed : undefined;
                  const validEnd = endParsed && isValid(endParsed) ? endParsed : undefined;
                  const rangeDays = validStart && validEnd && validEnd > validStart ? eachDayOfInterval({ start: validStart, end: validEnd }) : [];
                  const mods: Record<string, Date | Date[]> = {};
                  if (validStart) mods.tripStart = validStart;
                  if (rangeDays.length > 2) mods.tripRange = rangeDays.slice(1, -1);
                  const modStyles = {
                    tripStart: { backgroundColor: "hsl(var(--primary))", color: "hsl(var(--primary-foreground))", borderRadius: "50%" },
                    tripRange: { backgroundColor: "hsl(var(--primary) / 0.15)", borderRadius: "0" },
                  };
                  const nights = validStart && validEnd && validEnd > validStart ? differenceInDays(validEnd, validStart) : null;
                  const displayLabel = validEnd ? `${format(validEnd, "dd/MM/yyyy", { locale: ptBR })}${nights ? ` (${nights} noite${nights !== 1 ? "s" : ""})` : ""}` : null;
                  const defaultMo = validEnd || validStart || new Date();
                  return (
                    <Popover>
                      <PopoverTrigger asChild>
                        <Button variant="outline" className={cn("justify-start text-left font-normal w-full h-8 text-xs px-2.5 gap-1.5", !validEnd && "text-muted-foreground")}>
                          <CalendarIcon className="h-3.5 w-3.5 shrink-0" />
                          {displayLabel || "Selecione uma data"}
                        </Button>
                      </PopoverTrigger>
                      <PopoverContent className="w-auto p-0 z-[9999]" align="start">
                        <Calendar
                          mode="single"
                          selected={validEnd}
                          onSelect={(day) => changeTripDates(startDate, day ? format(day, "yyyy-MM-dd") : "")}
                          defaultMonth={defaultMo}
                          locale={ptBR}
                          className="pointer-events-auto"
                          disabled={validStart ? (date) => date <= validStart : undefined}
                          modifiers={mods}
                          modifiersStyles={modStyles}
                        />
                      </PopoverContent>
                    </Popover>
                  );
                })()}
              </div>
            </div>
            {/* §5.14 1.2: composição do grupo, casando com as tarifas ("Tarifa para") das cachoeiras. */}
            <div className="grid grid-cols-2 md:grid-cols-6 gap-5 pt-2" data-testid="group-composition">
              {([["adults", "Adultos"], ["children_6_12", "Crianças 6–12"], ["seniors_60", "60+"]] as const).map(([key, label]) => (
                <div key={key} className="space-y-1.5">
                  <Label className="text-xs" htmlFor={`comp-${key}`}>{label}</Label>
                  <Input id={`comp-${key}`} className="h-8 text-sm tabular-nums" type="number" min={0} placeholder="—"
                    value={groupComposition[key] ?? ""}
                    onChange={(e) => { const v = e.target.value; setIsDirty(true); setGroupComposition(c => ({ ...c, [key]: v === "" ? null : Math.max(0, parseInt(v) || 0) })); }} />
                </div>
              ))}
              <div className="md:col-span-3 flex flex-col justify-end gap-1 text-[11px]">
                {!compositionFilled(groupComposition) ? (
                  <span className="flex items-start gap-1.5 text-amber-700"><AlertTriangle className="h-3.5 w-3.5 shrink-0" />Composição do grupo não informada: as cachoeiras não são divididas por tarifa (adulto, criança, 60+).</span>
                ) : compositionTotal(groupComposition) !== numPeople ? (
                  <span className="flex items-start gap-1.5 text-amber-700"><AlertTriangle className="h-3.5 w-3.5 shrink-0" />A composição soma {compositionTotal(groupComposition)} {compositionTotal(groupComposition) === 1 ? "pessoa" : "pessoas"}; o grupo tem {numPeople}.</span>
                ) : (
                  <span className="text-muted-foreground">Composição confere com o grupo ({numPeople}).</span>
                )}
                {waterfallTariffGaps.map(gap => (
                  <span key={gap.name} className="flex items-start gap-1.5 text-amber-700"><AlertTriangle className="h-3.5 w-3.5 shrink-0" />{gap.name}: sem tarifa marcada para {gap.missing.map(a => audienceLabels[a]).join(", ")} — {gap.missing.length === 1 ? "ficou" : "ficaram"} na de adulto (marque "Tarifa para" nas variações em Produtos → Cachoeiras).</span>
                ))}
              </div>
            </div>
            {/* §5.14 2.1: o valor do Serviço ATMOS por pessoa/dia é dado geral; em cada dia ele aparece como linha automática. */}
            <div className="grid grid-cols-2 md:grid-cols-6 gap-5 pt-2" data-testid="atmos-service">
              <div className="space-y-1.5 col-span-2 md:col-span-1">
                <Label className="text-xs">Serviço ATMOS por pessoa/dia (R$) *</Label>
                <CurrencyInput aria-label="Valor do serviço por pessoa/dia" className="h-8 text-sm tabular-nums" min={0} value={proposalId ? (atmosService.price_per_person_day ?? "") : (atmosService.price_per_person_day || "")} onValueChange={(value) => setAtmosService((s) => ({ ...s, price_per_person_day: value }))} required />
                <p className="text-[11px] text-muted-foreground">{numPeople} pax × {numDays} dias × {formatBRL(Number(atmosService.price_per_person_day) || 0)} = <span className="font-medium text-foreground tabular-nums">{formatBRL(atmosRevenue)}</span></p>
              </div>
              <div className="space-y-1.5 col-span-2 md:col-span-5">
                <Label className="text-xs">Descrição do Serviço ATMOS (visível na proposta)</Label>
              <Textarea className="text-sm min-h-[60px]" placeholder="Curadoria 360, planejamento personalizado, suporte 24h..." value={atmosService.description} onChange={(e) => setAtmosService((s) => ({ ...s, description: e.target.value }))} />
              </div>
            </div>
            {atmosInsufficient && (
              <div className="mt-3 rounded-md border border-destructive/50 bg-destructive/10 p-3 text-destructive text-sm flex items-center gap-2">
                <AlertTriangle className="h-4 w-4 shrink-0" />
                Serviço ATMOS precisa ser maior que custos operacionais + impostos (mínimo: R$ {(numPeople * numDays > 0 ? (totalCosts + taxValue) / (numPeople * numDays) : 0).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} /pessoa/dia)
              </div>
            )}
          </div>


          {/* ── Section 3: Itens do Roteiro (with sidebar) ──────── */}
          <div className="space-y-4 bg-white p-6 md:p-8 rounded-[2rem] shadow-sm border border-black/[0.04]">
            <div className="flex items-center justify-between mb-2">
              <h3 className="text-xs font-black text-foreground/80 uppercase tracking-widest">Itens do Roteiro</h3>
              <div className="flex items-center gap-3 ml-auto mr-3 text-xs">
                <span className={pendingCount > 0 ? "text-amber-700 font-medium" : "text-green-700"}>
                  {pendingCount > 0
                    ? `${pendingCount} ${pendingCount === 1 ? "custo pendente" : "custos pendentes"} de validação (${formatBRL(pendingCost())})`
                    : filledLines.length > 0 || proposalAccommodations.some(a => a.is_selected) ? "Todos os custos validados" : ""}
                </span>
                {(pendingValidation.length > 0 || onlyPendingValidation) && (
                  <label className="flex items-center gap-1.5 cursor-pointer">
                    <Checkbox checked={onlyPendingValidation} onCheckedChange={(v) => setOnlyPendingValidation(v === true)} aria-label="Mostrar só pendentes" />
                    Só pendentes
                  </label>
                )}
              </div>
            </div>

            <div className="space-y-3">
                {Array.from({ length: numDays }, (_, i) => i + 1).map((dayNum) => (
                  <div key={dayNum}>{renderDayCard(dayNum)}</div>
                ))}
            </div>
          </div>

          {/* ── Section 3.5: Hospedagens do Roteiro ─────────────── */}
          <ProposalAccommodationsSection
            accommodations={proposalAccommodations}
            onChange={(accs) => { setProposalAccommodations(accs); setIsDirty(true); }}
            catalogItems={catalogItems}
            numPeople={numPeople}
            startDate={startDate}
            issuesInvoice={(productId) => supplierIssuesInvoice({ catalog_item_id: productId } as DayItem)}
            segment={segment}
          />

          {/* ── Itens gerais da viagem (§5.14 4.1, decisão #10) ── */}
          {renderGeneralItems()}

          {/* ── Custos operacionais antigos: só em proposta travada que ainda os tem (decisão #10) ── */}
          {costItems.length > 0 && (
          <div className="rounded-[2rem] p-6 md:p-8 space-y-5 bg-white shadow-sm border border-black/[0.04]">
            <h4 className="font-black text-sm uppercase tracking-widest flex items-center gap-2 mb-2">
              <TrendingUp className="h-4 w-4 text-primary" />
              Custos Operacionais (antigos)
            </h4>
            <p className="text-xs text-muted-foreground">Proposta aprovada ou com contrato assinado: os custos operacionais antigos ficam como estavam. Em propostas novas, use "Itens gerais da viagem".</p>

            <div className="space-y-2">
              {costItems.length > 0 && (
                <div className="grid grid-cols-[1fr_60px_100px_80px_160px_200px_auto] gap-2 text-[10px] text-muted-foreground px-1">
                  <span>Descrição</span>
                  <span className="text-center">Dias</span>
                  <span className="text-center">Valor/dia</span>
                  <span className="text-center">Total</span>
                  <span>Conta</span>
                  <span>Fornecedor</span>
                  <span></span>
                </div>
              )}
              {costItems.map((ci, idx) => (
                <div key={idx} className="grid grid-cols-[1fr_60px_140px_80px_160px_200px_auto] gap-2 items-end">
                  <Input className="h-8 text-sm" placeholder="Descrição do custo" value={ci.description} onChange={(e) => {
                    const arr = [...costItems]; arr[idx] = { ...arr[idx], description: e.target.value }; setCostItems(arr);
                  }} />
                  <Input className="h-8 text-sm tabular-nums text-center" type="number" min={0.5} step="0.5" placeholder="Dias" value={ci.days || 1} onChange={(e) => {
                    const d = parseFloat(e.target.value) || 1;
                    const arr = [...costItems]; arr[idx] = { ...arr[idx], days: d, amount: moneyProduct(d, arr[idx].unit_amount) }; setCostItems(arr);
                  }} />
                  <CurrencyInput aria-label="Custo por dia" className="h-8 text-sm tabular-nums" placeholder="R$ 0,00/dia" value={ci.unit_amount} onValueChange={(ua) => {
                    const arr = [...costItems]; arr[idx] = { ...arr[idx], unit_amount: ua, amount: moneyProduct(arr[idx].days || 1, ua) }; setCostItems(arr);
                  }} />
                  <span className="h-8 flex items-center text-xs tabular-nums text-muted-foreground">= {formatBRL(ci.amount)}</span>
                  <Select value={ci.account_id || "none"} onValueChange={(v) => {
                    const arr = [...costItems]; arr[idx] = { ...arr[idx], account_id: v === "none" ? null : v }; setCostItems(arr);
                  }}>
                    <SelectTrigger className="h-8 text-xs"><SelectValue placeholder="Conta" /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="none">Sem conta</SelectItem>
                      {costAccounts.map((a) => <SelectItem key={a.id} value={a.id}>{a.code} {a.name}</SelectItem>)}
                    </SelectContent>
                  </Select>
                  <Select value={ci.supplier_id || "none"} onValueChange={(v) => {
                    const arr = [...costItems]; arr[idx] = { ...arr[idx], supplier_id: v === "none" ? null : v }; setCostItems(arr);
                  }}>
                    <SelectTrigger className="h-8 text-xs"><SelectValue placeholder="Fornecedor" /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="none">Não informado</SelectItem>
                      {costSuppliers.map((supplier) => <SelectItem key={supplier.id} value={supplier.id}>{supplier.name}</SelectItem>)}
                    </SelectContent>
                  </Select>
                  <Button type="button" size="icon" variant="ghost" className="h-8 w-8 text-destructive" onClick={() => setCostItems(costItems.filter((_, i) => i !== idx))}><Trash2 className="h-3.5 w-3.5" /></Button>
                </div>
              ))}
            </div>


            <div className="flex justify-between font-semibold text-sm pt-2 border-t border-border">
              <span>Total custos operacionais</span>
              <span className="tabular-nums">{formatBRL(totalCosts)}</span>
            </div>
          </div>
          )}

          {/* ── Orçamento do Cliente (inline) ──────────────────── */}
          {renderFinancialSummary()}

          {/* ── Section 6: Condições de Pagamento ──────────────── */}
          <div className="border border-border rounded-lg p-4 space-y-3 bg-muted/10">
            <h4 className="font-semibold text-sm">Condições de Pagamento</h4>
            {paymentTerms.map((inst, idx) => {
              const setInst = (patch: Partial<PaymentInstallment>) => { const arr = [...paymentTerms]; arr[idx] = { ...arr[idx], ...patch }; setPaymentTerms(arr); };
              const method = paymentMethods.find(m => m.id === inst.payment_method_id);
              const hasCardRates = Object.keys(method?.installment_fees || {}).length > 0;
              const line = feeInfo.lines[idx];
              return (
              <div key={idx} className="space-y-1.5 pb-2 border-b border-border/50 last:border-0">
              <div className="grid grid-cols-[1fr_80px_1fr_auto] gap-2 items-end">
                <Input className="h-8 text-sm" placeholder="Descrição" value={inst.label} onChange={(e) => {
                  const arr = [...paymentTerms]; arr[idx] = { ...arr[idx], label: e.target.value }; setPaymentTerms(arr);
                }} />
                <Input className="h-8 text-sm font-mono text-center" type="number" min={0} max={100} step="1" value={inst.percent} onChange={(e) => {
                  const arr = [...paymentTerms]; arr[idx] = { ...arr[idx], percent: parseFloat(e.target.value) || 0 }; setPaymentTerms(arr);
                }} />
                <Select value={inst.due_rule} onValueChange={(v) => {
                  const arr = [...paymentTerms]; arr[idx] = { ...arr[idx], due_rule: v }; setPaymentTerms(arr);
                }}>
                  <SelectTrigger className="h-8 text-xs"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="on_booking">Na reserva</SelectItem>
                    <SelectItem value="3_months_before">3 meses antes</SelectItem>
                    <SelectItem value="7_days_before">7 dias antes</SelectItem>
                    <SelectItem value="5_days_before">5 dias antes</SelectItem>
                    <SelectItem value="1_days_before">1 dia antes</SelectItem>
                    <SelectItem value="custom">Personalizado</SelectItem>
                  </SelectContent>
                </Select>
                <Button type="button" size="icon" variant="ghost" className="h-8 w-8 text-destructive" onClick={() => setPaymentTerms(paymentTerms.filter((_, i) => i !== idx))}>
                  <Trash2 className="h-3.5 w-3.5" />
                </Button>
              </div>
              <div className="grid grid-cols-[1fr_90px_1fr] gap-2 items-center" data-testid={`installment-fee-${idx}`}>
                <Select value={inst.payment_method_id || "none"} onValueChange={(v) => {
                  const m = paymentMethods.find(x => x.id === v);
                  setInst({ payment_method_id: v === "none" ? null : v, card_installments: null, fee_payer: v === "none" ? null : (inst.fee_payer ?? m?.fee_payer ?? null) });
                }}>
                  <SelectTrigger className="h-8 text-xs" aria-label="Forma de pagamento"><SelectValue placeholder="Forma" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">Forma não definida</SelectItem>
                    {paymentMethods.filter(m => m.is_active || m.id === inst.payment_method_id).map(m => (
                      <SelectItem key={m.id} value={m.id}>{m.name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {method && hasCardRates ? (
                  <Select value={String(inst.card_installments || 1)} onValueChange={(v) => setInst({ card_installments: Number(v) === 1 ? null : Number(v) })}>
                    <SelectTrigger className="h-8 text-xs" aria-label="Parcelas no cartão"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {Array.from({ length: 12 }, (_, i) => i + 1).map(n => <SelectItem key={n} value={String(n)}>{n}x</SelectItem>)}
                    </SelectContent>
                  </Select>
                ) : <span />}
                {method ? (
                  <Select value={inst.fee_payer || "undefined"} onValueChange={(v) => setInst({ fee_payer: v === "undefined" ? null : v as FeePayer })}>
                    <SelectTrigger className="h-8 text-xs" aria-label="Quem paga a taxa"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="undefined">Quem paga a taxa: a definir</SelectItem>
                      <SelectItem value="atmos">Taxa paga pela ATMOS</SelectItem>
                      <SelectItem value="client">Taxa paga pelo cliente</SelectItem>
                    </SelectContent>
                  </Select>
                ) : <span />}
              </div>
              {line && calcVersion === CALC_V2 && totalCharged > 0 && (
                <p className="text-[11px] text-muted-foreground tabular-nums">
                  Parcela {formatBRL(line.amount)}
                  {line.status === "ok" && <> · taxa {String(line.rate).replace(".", ",")}% = {formatBRL(line.fee ?? 0)}{inst.fee_payer === "client" ? <> · <span className="font-medium text-foreground">cliente paga {formatBRL(line.amountDue)}</span> (acréscimo fora do total)</> : inst.fee_payer === "atmos" ? " (custo da ATMOS)" : " (custo da ATMOS até definir quem paga)"}</>}
                  {line.status === "rate_missing" && <span className="text-amber-700"> · Taxa a verificar para {inst.card_installments || 1}x</span>}
                </p>
              )}
              </div>
              );
            })}
            <div className="flex gap-2">
              <Button type="button" size="sm" variant="outline" onClick={() => setPaymentTerms([...paymentTerms, { label: "", percent: 0, due_rule: "custom" }])}>
                <Plus className="h-3.5 w-3.5 mr-1" /> Parcela
              </Button>
              {paymentTerms.length === 0 && segment === "b2b" && (
                <Button type="button" size="sm" variant="ghost" className="text-xs" onClick={() => setPaymentTerms([...DEFAULT_B2B_PAYMENT_TERMS])}>
                  Usar padrão B2B (10/40/50)
                </Button>
              )}
            </div>
            {paymentTerms.length > 0 && (
              <p className="text-xs text-muted-foreground">
                Total: {paymentTerms.reduce((s, p) => s + p.percent, 0)}%
              </p>
            )}
          </div>

          <div className="space-y-2">
            <Label>Observações</Label>
            <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={3} />
          </div>
          </fieldset>

        </form>
        </div>
        <div data-proposal-footer className="relative shrink-0 flex gap-3 border-t border-border/50 bg-background px-4 md:px-8 py-3">
            <Button type="button" variant="outline" onClick={() => handleDialogClose(false)}>Cancelar</Button>
            <Button type="submit" form={proposalFormId} className="flex-1" disabled={saveMutation.isPending || (!contentLocked && (atmosInsufficient || !!pricing.error))}>
              {saveMutation.isPending ? "Salvando..." : contentLocked ? "Salvar andamento" : "Salvar Proposta"}
            </Button>
        </div>
      </DialogContent>

      {/* Aprovar ou enviar contrato com custo pendente de validação (§5.14 item 5) */}
      <AlertDialog open={!!pendingDates} onOpenChange={(o) => { if (!o) setPendingDates(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>As novas datas apagam dias com itens</AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="space-y-2 text-sm">
                <p>Com as novas datas a viagem passa a ter {pendingDates?.days} dias. {pendingDates?.lost.length === 1 ? "Este item será apagado" : "Estes itens serão apagados"}:</p>
                <ul className="list-disc list-inside max-h-48 overflow-y-auto text-xs">
                  {pendingDates?.lost.map((c) => (
                    <li key={c._uid}>Dia {c.day_number} — {c.item_name || c.category}</li>
                  ))}
                </ul>
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Manter as datas atuais</AlertDialogCancel>
            <AlertDialogAction onClick={() => {
              if (!pendingDates) return;
              setStartDate(pendingDates.start); setEndDate(pendingDates.end); applyTripDays(pendingDates.days); setPendingDates(null);
            }}>Mudar datas e apagar</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <AlertDialog open={pendingValidationConfirm} onOpenChange={setPendingValidationConfirm}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{pendingCount > 0 ? "Há custos não validados" : "Há itens com preço sob consulta"}</AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="space-y-2 text-sm">
                {pendingCount > 0 && <>
                <p>{pendingCount} {pendingCount === 1 ? "item ainda não teve o custo validado" : "itens ainda não tiveram o custo validado"}:</p>
                <ul className="list-disc list-inside max-h-48 overflow-y-auto text-xs">
                  {pendingValidation.map((c) => (
                    <li key={c._uid}>{itemPlace(c)} — {c.item_name || c.category} ({formatBRL(lineFigures(c).cost)})</li>
                  ))}
                  {pendingLodging.map((r, i) => <li key={`h${i}`}>Hospedagem — {r.name} · {modalityLabel(r.type)} ({formatBRL(r.cost)}{r.direct ? ", pago direto ao hotel" : ""})</li>)}
                </ul>
                </>}
                {priceOnRequestLines.length > 0 && <>
                <p>{priceOnRequestLines.length} {priceOnRequestLines.length === 1 ? "item está" : "itens estão"} com preço sob consulta e sem valor:</p>
                <ul className="list-disc list-inside max-h-48 overflow-y-auto text-xs">
                  {priceOnRequestLines.map((c) => <li key={c._uid}>{itemPlace(c)} — {c.item_name || c.category}</li>)}
                </ul>
                </>}
                <p>Deseja {status === "approved" ? "aprovar" : "enviar o contrato"} mesmo assim?</p>
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Voltar e validar</AlertDialogCancel>
            <AlertDialogAction onClick={() => { setPendingValidationConfirm(false); saveMutation.mutate(); }}>Salvar mesmo assim</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      {/* Wishlist Sheet */}
      <Sheet open={wishlistSheetOpen} onOpenChange={setWishlistSheetOpen}>
        <SheetContent className="w-full sm:max-w-md overflow-y-auto">
          <SheetHeader className="pb-4 border-b border-border">
            <SheetTitle className="flex items-center gap-2">
              <Heart className="h-4 w-4" />
              Wishlist do Cliente
            </SheetTitle>
          </SheetHeader>
          <div className="mt-4 space-y-6">
            {/* Decisão #56: favoritos atuais da conta do cliente, marcando os que já estão na proposta. */}
            {prospectId && (
              <div className="rounded-xl border border-border">
                <p className="px-4 pt-3 text-xs font-bold uppercase tracking-widest">Favoritos no site</p>
                <ClientFavorites prospectId={prospectId} refs={proposalRefs(
                  (catalogItems as any[]).filter(p => grid.some(c => c.catalog_item_id === p.id) || proposalAccommodations.some((a: any) => a.product_id === p.id)),
                  grid.map(c => c.item_name),
                )} />
              </div>
            )}
            {wishlistLoading ? (
              <p className="text-sm text-muted-foreground">Carregando...</p>
            ) : !wishlistData ? (
              <ManualWishlistForm
                prospectId={prospectId!}
                prospectEmail={null}
                onCreated={(data) => setWishlistData(data)}
              />
            ) : (
              <>
                {/* Wishlist items grouped by type */}
                {wishlistData.items && Array.isArray(wishlistData.items) && wishlistData.items.length > 0 && (() => {
                  const typeLabel: Record<string, string> = {
                    itinerary: "Roteiro", waterfall: "Cachoeira", experience: "Experiências",
                    accommodation: "Hospedagem", service: "Serviços",
                  };
                  const items = wishlistData.items as { name: string; type: string; details?: string }[];
                  const groups: Record<string, typeof items> = {};
                  items.forEach(item => {
                    const label = typeLabel[item.type] || item.type;
                    if (!groups[label]) groups[label] = [];
                    groups[label].push(item);
                  });
                  return (
                    <div>
                      <div className="flex items-center gap-2 text-sm font-semibold text-foreground mb-3">
                        <Heart className="h-4 w-4 text-accent" />
                        Itens da Wishlist
                      </div>
                      <div className="space-y-4">
                        {Object.entries(groups).map(([type, gItems]) => (
                          <div key={type}>
                            <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-1">{type}</p>
                            <div className="space-y-1">
                              {gItems.map((item, i) => (
                                <div key={i} className="flex items-center justify-between gap-2 text-sm bg-muted rounded px-3 py-1.5 group/wishitem">
                                  <div className="truncate flex-1">
                                    {item.name}
                                    {item.details && <span className="text-muted-foreground"> — {item.details}</span>}
                                  </div>
                                  <Button
                                    type="button"
                                    variant="ghost" 
                                    size="sm" 
                                    className="h-6 px-2 text-[10px] bg-primary/10 text-primary hover:bg-primary hover:text-white transition-colors"
                                    onClick={() => handleImportWishlistItem(item)}
                                  >
                                    Importar
                                  </Button>
                                </div>
                              ))}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  );
                })()}
                {/* Questionnaire answers - matching AdminQuotes style */}
                {(wishlistData.original_answers || wishlistData.answers) && typeof (wishlistData.original_answers || wishlistData.answers) === "object" && Object.keys(wishlistData.original_answers || wishlistData.answers).length > 0 && (() => {
                  const answerLabels: Record<string, string> = {
                    status: "Situação", startDate: "Início da viagem", endDate: "Fim da viagem",
                    numDays: "Nº Diárias",
                    groupSize: "Pessoas no grupo", children: "Crianças", mobility: "Mobilidade",
                    mobilityDetails: "Detalhes de mobilidade", transport: "Transporte",
                    hasAccommodation: "Hospedagem reservada", accommodationLocation: "Local da hospedagem",
                    notes: "Observações", profileType: "Perfil",
                  };
                  const answerKeyOrder = [
                    "status", "startDate", "endDate", "numDays", "groupSize", "children",
                    "mobility", "mobilityDetails", "transport", "hasAccommodation",
                    "accommodationLocation", "notes",
                  ];
                  const answers = (wishlistData.original_answers || wishlistData.answers) as Record<string, unknown>;
                  return (
                    <div>
                      <div className="flex items-center gap-2 text-sm font-semibold text-foreground mb-3">
                        <ClipboardList className="h-4 w-4 text-accent" />
                        Respostas do Questionário
                      </div>
                      <div className="space-y-2">
                        {answerKeyOrder.map((key) => {
                          const value = answers[key];
                          if (!value) return null;
                          const displayValue = (key === "startDate" || key === "endDate")
                            ? new Date(String(value)).toLocaleDateString("pt-BR")
                            : String(value);
                          return (
                            <div key={key} className="text-sm bg-muted rounded px-3 py-2">
                              <span className="text-muted-foreground text-xs">{answerLabels[key] || key}: </span>
                              <span className="text-foreground">{displayValue}</span>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  );
                })()}
                <div className="text-xs text-muted-foreground">
                  Solicitação em {new Date(wishlistData.created_at).toLocaleDateString("pt-BR")}
                </div>
              </>
            )}
          </div>
        </SheetContent>
      </Sheet>
      {/* Feedback Sheet */}
      <Sheet open={feedbackSheetOpen} onOpenChange={setFeedbackSheetOpen}>
        <SheetContent className="w-full sm:max-w-md overflow-y-auto">
          <SheetHeader className="pb-4 border-b border-border">
            <SheetTitle>Ajustes e Dúvidas do Cliente</SheetTitle>
          </SheetHeader>
          <div className="space-y-4 pt-4">
            {(() => {
              const changes = feedbackMessages.filter(f => f.type === "change_request");
              const questions = feedbackMessages.filter(f => f.type === "question");
              return (
                <>
                  {changes.length > 0 && (
                    <div className="space-y-2">
                      <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide flex items-center gap-1.5">
                        <PenLine className="h-3 w-3" /> Solicitações de Ajustes ({changes.length})
                      </p>
                      {changes.map((m) => (
                        <div key={m.id} className={`flex items-start gap-3 rounded-md px-3 py-2.5 text-sm ${m.is_resolved ? "bg-muted/30" : "bg-muted/60"}`}>
                          <Checkbox
                            checked={m.is_resolved}
                            onCheckedChange={(checked) => toggleFeedbackResolved(m.id, !!checked)}
                            className="mt-0.5 shrink-0"
                          />
                          <div className={m.is_resolved ? "line-through opacity-50" : ""}>
                            <p>{m.content}</p>
                            <p className="text-[10px] text-muted-foreground mt-1.5">{new Date(m.created_at).toLocaleString("pt-BR")}</p>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                  {questions.length > 0 && (
                    <div className="space-y-2">
                      <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide flex items-center gap-1.5">
                        <HelpCircle className="h-3 w-3" /> Dúvidas ({questions.length})
                      </p>
                      {questions.map((m) => (
                        <div key={m.id} className={`flex items-start gap-3 rounded-md px-3 py-2.5 text-sm ${m.is_resolved ? "bg-muted/30" : "bg-muted/60"}`}>
                          <Checkbox
                            checked={m.is_resolved}
                            onCheckedChange={(checked) => toggleFeedbackResolved(m.id, !!checked)}
                            className="mt-0.5 shrink-0"
                          />
                          <div className={m.is_resolved ? "line-through opacity-50" : ""}>
                            <p>{m.content}</p>
                            <p className="text-[10px] text-muted-foreground mt-1.5">{new Date(m.created_at).toLocaleString("pt-BR")}</p>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                  {feedbackMessages.length === 0 && (
                    <p className="text-sm text-muted-foreground text-center py-8">Nenhum ajuste ou dúvida recebido.</p>
                  )}
                </>
              );
            })()}
          </div>
        </SheetContent>
      </Sheet>
      <AlertDialog open={showExitConfirm} onOpenChange={setShowExitConfirm}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Alterações não salvas</AlertDialogTitle>
            <AlertDialogDescription>
              Você tem alterações que ainda não foram salvas. O que deseja fazer?
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="flex-col sm:flex-row gap-2">
            <AlertDialogCancel>Continuar editando</AlertDialogCancel>
            <Button
              variant="destructive"
              onClick={() => {
                setShowExitConfirm(false);
                setIsDirty(false);
                onOpenChange(false);
              }}
            >
              Sair sem salvar
            </Button>
            <AlertDialogAction
              disabled={saveMutation.isPending || atmosInsufficient || !!pricing.error}
              onClick={() => {
                setShowExitConfirm(false);
                // Wait for the confirmation to release its focus trap, then use
                // the same native validation/submit path as the visible Save button.
                requestAnimationFrame(() => proposalFormRef.current?.requestSubmit());
              }}
            >
              Salvar e sair
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <SignatureReviewDialog
        proposalId={signatureReviewId}
        open={!!signatureReviewId}
        onOpenChange={o => { if (!o) { setSignatureReviewId(null); onOpenChange(false); } }}
      />
    </Dialog>
  );
}
