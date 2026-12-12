import { isApprovedProposalStatus, APPROVED_PROPOSAL_STATUSES } from "@/lib/proposalStatus";
import { useState, useEffect, useCallback, useMemo } from "react";
import { useNavigate } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Progress } from "@/components/ui/progress";
import { 
  ChevronLeft, ChevronRight, CalendarDays, Plus, MapPin, CheckSquare, 
  AlertTriangle, UserX, Clock, Users, Headset, Map, ExternalLink, 
  MessageSquarePlus, Phone, Mail, Building2, Tag, LayoutDashboard, Search, Filter
} from "lucide-react";
import { format, startOfMonth, endOfMonth, eachDayOfInterval, addMonths, subMonths, isSameDay, getDay, differenceInDays } from "date-fns";
import { ptBR } from "date-fns/locale";
import { useToast } from "@/hooks/use-toast";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { motion, AnimatePresence } from "framer-motion";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any;

const DEFAULT_CHECKLIST_TASKS = [
  "Confirmar guia indicado",
  "Encomendar lanche de trilha",
  "Reservar experiências",
  "Confirmar hospedagem",
  "Confirmar transfer",
];

/* ─── Rich Calendar Grid with mini-cards ─── */
function CalendarGrid({
  currentMonth, setCurrentMonth, selectedDate, setSelectedDate, proposalsByDay, colorFn,
}: {
  currentMonth: Date; setCurrentMonth: (fn: (d: Date) => Date) => void;
  selectedDate: Date | null; setSelectedDate: (d: Date) => void;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  proposalsByDay: Record<string, any[]>;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  colorFn?: (item: any) => string;
}) {
  const monthStart = startOfMonth(currentMonth);
  const monthEnd = endOfMonth(currentMonth);
  const days = eachDayOfInterval({ start: monthStart, end: monthEnd });
  const startPadding = getDay(monthStart);

  const defaultColor = (p: any) =>
    p.segment === "b2b"
      ? "bg-blue-100 text-blue-800 dark:bg-blue-900/40 dark:text-blue-300"
      : "bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300";

  const getColor = colorFn || defaultColor;

  return (
    <Card className="lg:col-span-2 rounded-[2rem] border-admin-border/60 shadow-sm overflow-hidden bg-white/50 backdrop-blur-sm">
      <CardHeader className="pb-4 border-b border-admin-border/40">
        <div className="flex items-center justify-between">
          <Button size="icon" variant="ghost" onClick={() => setCurrentMonth(m => subMonths(m, 1))}>
            <ChevronLeft className="h-4 w-4" />
          </Button>
          <CardTitle className="text-sm font-black uppercase tracking-[0.2em] text-admin-primary">
            {format(currentMonth, "MMMM yyyy", { locale: ptBR })}
          </CardTitle>
          <Button size="icon" variant="ghost" onClick={() => setCurrentMonth(m => addMonths(m, 1))}>
            <ChevronRight className="h-4 w-4" />
          </Button>
        </div>
      </CardHeader>
      <CardContent>
        <div className="grid grid-cols-7 gap-px bg-border rounded-lg overflow-hidden">
          {["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"].map(d => (
            <div key={d} className="text-center text-xs font-medium text-muted-foreground py-2 bg-muted/30">{d}</div>
          ))}
          {Array.from({ length: startPadding }).map((_, i) => <div key={`pad-${i}`} className="bg-background min-h-[60px] md:min-h-[80px]" />)}
          {days.map(day => {
            const key = format(day, "yyyy-MM-dd");
            const dayProposals = proposalsByDay[key] || [];
            const isSelected = selectedDate && isSameDay(day, selectedDate);
            const isToday = isSameDay(day, new Date());
            const maxShow = 2;
            const extra = dayProposals.length - maxShow;

            return (
              <button
                key={day.toISOString()}
                onClick={() => setSelectedDate(day)}
                className={`relative min-h-[60px] md:min-h-[80px] p-1 text-left transition-colors bg-background hover:bg-muted/50 flex flex-col
                  ${isSelected ? "ring-2 ring-primary ring-inset" : ""}
                  ${isToday ? "bg-accent/20" : ""}
                `}
              >
                <span className={`text-xs font-medium mb-0.5 ${isToday ? "text-primary font-bold" : "text-muted-foreground"}`}>
                  {format(day, "d")}
                </span>
                <div className="flex flex-col gap-0.5 overflow-hidden flex-1">
                  {dayProposals.slice(0, maxShow).map((p, idx) => (
                    <div
                      key={p.id + "-" + idx}
                      className={`text-[9px] leading-tight px-1 py-0.5 rounded truncate font-medium ${getColor(p)}`}
                    >
                      {p.prospects?.name || p.name || p.title}
                    </div>
                  ))}
                  {extra > 0 && (
                    <span className="text-[9px] text-muted-foreground font-medium">+{extra} mais</span>
                  )}
                </div>
              </button>
            );
          })}
        </div>
      </CardContent>
    </Card>
  );
}

/* ─── ROTEIROS TAB ─── */
function RoteirosTab() {
  const { toast } = useToast();
  const [currentMonth, setCurrentMonth] = useState(new Date());
  const [selectedDate, setSelectedDate] = useState<Date | null>(null);
  const [filterSegment, setFilterSegment] = useState("all");
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [proposals, setProposals] = useState<any[]>([]);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [allChecklist, setAllChecklist] = useState<any[]>([]);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [checklist, setChecklist] = useState<any[]>([]);
  const [selectedProposalId, setSelectedProposalId] = useState<string | null>(null);
  const [newTask, setNewTask] = useState("");
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [guides, setGuides] = useState<any[]>([]);
  const [guideDialogOpen, setGuideDialogOpen] = useState(false);
  const [guideProposalId, setGuideProposalId] = useState<string | null>(null);
  const [selectedGuideId, setSelectedGuideId] = useState<string>("none");
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [dayItems, setDayItems] = useState<any[]>([]);

  const monthStart = startOfMonth(currentMonth);
  const monthEnd = endOfMonth(currentMonth);
  const today = new Date();

  const fetchData = useCallback(async () => {
    let q = db.from("proposals")
      .select("id, title, code, start_date, end_date, num_days, num_people, segment, status, prospect_id, guide_id, prospects(name, company_name), guides(name)")
      .not("start_date", "is", null)
      // Decisão #41: viagens confirmadas = contrato assinado.
      .eq("contract_status", "signed")
      .or(`and(start_date.lte.${format(monthEnd, "yyyy-MM-dd")},end_date.gte.${format(monthStart, "yyyy-MM-dd")}),and(start_date.gte.${format(monthStart, "yyyy-MM-dd")},start_date.lte.${format(monthEnd, "yyyy-MM-dd")})`)
      .order("start_date");
    if (filterSegment !== "all") q = q.eq("segment", filterSegment);
    const [{ data: pData }, { data: clData }, { data: gData }] = await Promise.all([
      q,
      db.from("itinerary_checklist").select("*"),
      db.from("guides").select("id, name").eq("is_active", true).order("name"),
    ]);
    setProposals(pData ?? []);
    setAllChecklist(clData ?? []);
    setGuides(gData ?? []);
  }, [monthStart.toISOString(), monthEnd.toISOString(), filterSegment]);

  useEffect(() => { fetchData(); }, [fetchData]);

  const proposalsByDay = useMemo(() => {
    const map: Record<string, typeof proposals> = {};
    proposals.forEach(p => {
      if (!p.start_date) return;
      const start = new Date(p.start_date);
      const end = p.end_date ? new Date(p.end_date) : start;
      eachDayOfInterval({ start, end }).forEach(d => {
        const key = format(d, "yyyy-MM-dd");
        if (!map[key]) map[key] = [];
        map[key].push(p);
      });
    });
    return map;
  }, [proposals]);

  const alerts = useMemo(() => {
    const noGuide = proposals.filter(p => !p.guide_id);
    const upcoming = proposals.filter(p => {
      if (!p.start_date) return false;
      const daysUntil = differenceInDays(new Date(p.start_date), today);
      return daysUntil >= 0 && daysUntil <= 7;
    });
    const upcomingWithPendingTasks = upcoming.filter(p => {
      const tasks = allChecklist.filter(t => t.proposal_id === p.id);
      return tasks.some(t => !t.is_done) || tasks.length === 0;
    });
    const totalPending = allChecklist.filter(t => {
      const prop = proposals.find(p => p.id === t.proposal_id);
      return prop && !t.is_done;
    }).length;
    // Marcos do doc de Alterações: falta 1 mês, faltam 7 dias, falta 1 dia.
    const milestones = proposals
      .map(p => ({ p, days: p.start_date ? differenceInDays(new Date(`${p.start_date}T12:00:00`), new Date(format(today, "yyyy-MM-dd") + "T12:00:00")) : null }))
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      .filter((x): x is { p: any; days: number } => x.days !== null && x.days >= 0 && x.days <= 30)
      .map(x => ({ ...x, label: x.days <= 1 ? (x.days === 0 ? "Começa hoje" : "Falta 1 dia") : x.days <= 7 ? `Faltam ${x.days} dias` : "Falta menos de 1 mês", tone: x.days <= 1 ? "bg-red-100 text-red-800" : x.days <= 7 ? "bg-amber-100 text-amber-800" : "bg-sky-100 text-sky-800" }))
      .sort((a, b) => a.days - b.days);
    return { noGuide, upcomingWithPendingTasks, totalPending, milestones };
  }, [proposals, allChecklist, today]);

  const dayProposals = useMemo(() => {
    if (!selectedDate) return [];
    const key = format(selectedDate, "yyyy-MM-dd");
    return proposalsByDay[key] || [];
  }, [selectedDate, proposalsByDay]);

  const openChecklist = async (proposalId: string) => {
    setSelectedProposalId(proposalId);
    setDayItems([]);
    const { data } = await db.from("itinerary_checklist").select("*").eq("proposal_id", proposalId).order("created_at");
    const existing = data ?? [];
    if (existing.length === 0) {
      // Decisão #41: lista padrão editável em Configurações (com a lista antiga como reserva).
      const { data: defaults } = await db.from("checklist_default_items").select("label").eq("is_active", true).order("sort_order");
      const labels: string[] = (defaults ?? []).map((d: { label: string }) => d.label);
      const inserts = (labels.length ? labels : DEFAULT_CHECKLIST_TASKS).map(t => ({ proposal_id: proposalId, task_label: t }));
      await db.from("itinerary_checklist").insert(inserts);
      const { data: seeded } = await db.from("itinerary_checklist").select("*").eq("proposal_id", proposalId).order("created_at");
      setChecklist(seeded ?? []);
    } else {
      setChecklist(existing);
    }
    if (selectedDate) {
      const proposal = proposals.find(p => p.id === proposalId);
      if (proposal?.start_date) {
        const dayNumber = differenceInDays(selectedDate, new Date(proposal.start_date)) + 1;
        if (dayNumber > 0) {
          const { data: items } = await db.from("proposal_day_items")
            .select("*").eq("proposal_id", proposalId).eq("day_number", dayNumber).order("item_index");
          setDayItems(items ?? []);
        }
      }
    }
  };

  const toggleTask = async (taskId: string, isDone: boolean) => {
    await db.from("itinerary_checklist").update({ is_done: !isDone }).eq("id", taskId);
    setChecklist(prev => prev.map(t => t.id === taskId ? { ...t, is_done: !isDone } : t));
  };

  const toggleNotApplicable = async (taskId: string, current: boolean) => {
    await db.from("itinerary_checklist").update({ not_applicable: !current, ...(!current ? { is_done: false } : {}) }).eq("id", taskId);
    setChecklist(prev => prev.map(t => t.id === taskId ? { ...t, not_applicable: !current, ...(!current ? { is_done: false } : {}) } : t));
  };

  const addCustomTask = async () => {
    if (!newTask.trim() || !selectedProposalId) return;
    const { data } = await db.from("itinerary_checklist").insert({ proposal_id: selectedProposalId, task_label: newTask.trim() }).select();
    if (data) setChecklist(prev => [...prev, ...data]);
    setNewTask("");
    toast({ title: "Tarefa adicionada" });
  };

  const assignGuide = async () => {
    if (!guideProposalId) return;
    const gid = selectedGuideId === "none" ? null : selectedGuideId;
    await db.from("proposals").update({ guide_id: gid }).eq("id", guideProposalId);
    toast({ title: gid ? "Guia atribuído" : "Guia removido" });
    setGuideDialogOpen(false);
    fetchData();
  };

  const getChecklistStats = (proposalId: string) => {
    const tasks = allChecklist.filter(t => t.proposal_id === proposalId);
    const applicable = tasks.filter(t => !t.not_applicable);
    const done = applicable.filter(t => t.is_done).length;
    return { total: applicable.length, done, pct: applicable.length > 0 ? (done / applicable.length) * 100 : 0 };
  };

  const categoryLabel = (cat: string) => {
    const map: Record<string, string> = { waterfall: "Cachoeira", experience: "Experiência", accommodation: "Hospedagem", service: "Serviço", transfer: "Transfer", meal: "Refeição", guide: "Guia" };
    return map[cat] || cat;
  };

  return (
    <div className="space-y-8">
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
        <motion.div whileHover={{ y: -4 }} className="bg-white rounded-[2rem] p-6 border border-admin-border/60 shadow-sm relative overflow-hidden group">
          <div className="absolute top-0 right-0 p-8 opacity-5 group-hover:opacity-10 transition-opacity">
            <Clock className="h-24 w-24 text-yellow-600" />
          </div>
          <p className="text-[10px] font-black uppercase tracking-[0.2em] text-muted-foreground mb-1">Próximos 7 dias</p>
          <div className="flex items-baseline gap-2">
            <p className={`text-3xl font-black tracking-tight ${alerts.upcomingWithPendingTasks.length > 0 ? "text-yellow-600" : "text-admin-primary"}`}>
              {alerts.upcomingWithPendingTasks.length}
            </p>
            <p className="text-[10px] font-bold text-muted-foreground uppercase tracking-widest">Roteiros Pendentes</p>
          </div>
        </motion.div>

        <motion.div whileHover={{ y: -4 }} className="bg-white rounded-[2rem] p-6 border border-admin-border/60 shadow-sm relative overflow-hidden group">
          <div className="absolute top-0 right-0 p-8 opacity-5 group-hover:opacity-10 transition-opacity">
            <UserX className="h-24 w-24 text-destructive" />
          </div>
          <p className="text-[10px] font-black uppercase tracking-[0.2em] text-muted-foreground mb-1">Alerta Logística</p>
          <div className="flex items-baseline gap-2">
            <p className={`text-3xl font-black tracking-tight ${alerts.noGuide.length > 0 ? "text-destructive" : "text-admin-primary"}`}>
              {alerts.noGuide.length}
            </p>
            <p className="text-[10px] font-bold text-muted-foreground uppercase tracking-widest">Sem Guia</p>
          </div>
        </motion.div>

        <motion.div whileHover={{ y: -4 }} className="bg-white rounded-[2rem] p-6 border border-admin-border/60 shadow-sm relative overflow-hidden group">
          <div className="absolute top-0 right-0 p-8 opacity-5 group-hover:opacity-10 transition-opacity">
            <AlertTriangle className="h-24 w-24 text-orange-600" />
          </div>
          <p className="text-[10px] font-black uppercase tracking-[0.2em] text-muted-foreground mb-1">Checklist Mensal</p>
          <div className="flex items-baseline gap-2">
            <p className="text-3xl font-black text-orange-600 tracking-tight">{alerts.totalPending}</p>
            <p className="text-[10px] font-bold text-muted-foreground uppercase tracking-widest">Tarefas</p>
          </div>
        </motion.div>
      </div>

      {alerts.milestones.length > 0 && (
        <div className="bg-white rounded-[2rem] p-6 border border-admin-border/60 shadow-sm space-y-3" data-trip-milestones>
          <p className="text-[10px] font-black uppercase tracking-[0.2em] text-muted-foreground">Próximas viagens · marcos de 1 mês, 7 dias e 1 dia</p>
          <ul className="space-y-2">
            {alerts.milestones.map(({ p, label, tone }) => (
              <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 text-sm">
                <span className="font-semibold text-admin-primary">{p.title}<span className="font-normal text-muted-foreground"> · {p.prospects?.company_name || p.prospects?.name || ""} · {format(new Date(`${p.start_date}T12:00:00`), "dd/MM")} · {String(p.segment || "").toUpperCase()}</span></span>
                <span className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${tone}`}>{label}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      <AnimatePresence>
        {alerts.upcomingWithPendingTasks.length > 0 && (
          <motion.div 
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: "auto" }}
            exit={{ opacity: 0, height: 0 }}
            className="overflow-hidden"
          >
            <div className="bg-yellow-500/[0.03] border border-yellow-500/10 rounded-[2rem] p-6 space-y-4">
              <div className="flex items-center gap-3">
                <div className="p-2 rounded-xl bg-yellow-500/10">
                  <AlertTriangle className="h-5 w-5 text-yellow-600 animate-pulse" />
                </div>
                <h3 className="font-black text-yellow-700 uppercase tracking-wider text-sm">Roteiros próximos com pendências</h3>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {alerts.upcomingWithPendingTasks.map(p => {
                  const daysUntil = differenceInDays(new Date(p.start_date), today);
                  const stats = getChecklistStats(p.id);
                  return (
                    <motion.div 
                      key={p.id} 
                      whileHover={{ scale: 1.02 }}
                      className="flex items-center justify-between bg-white rounded-2xl p-4 shadow-sm border border-admin-border/40 group"
                    >
                      <div className="space-y-0.5">
                        <p className="font-bold text-admin-primary text-sm">{p.code} — {p.prospects?.name || p.title}</p>
                        <div className="flex items-center gap-2">
                          <Badge variant="outline" className="text-[8px] font-black uppercase tracking-wider px-2 border-admin-primary/20 text-admin-primary/60">{p.segment}</Badge>
                          <span className={`text-[10px] font-black ${daysUntil <= 2 ? "text-destructive" : "text-yellow-600"}`}>
                            {daysUntil === 0 ? "HOJE" : `${daysUntil}d`}
                          </span>
                        </div>
                      </div>
                      <div className="text-right shrink-0">
                        <p className="text-[10px] font-black text-muted-foreground/60">{stats.done}/{stats.total} tarefas</p>
                      </div>
                    </motion.div>
                  );
                })}
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      <div className="flex flex-col sm:flex-row gap-4 items-center bg-white/50 backdrop-blur-sm p-2 rounded-[2rem] border border-admin-border/40">
        <div className="relative flex-1 w-full">
          <Search className="absolute left-4 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
          <Input 
            placeholder="Buscar roteiros..." 
            className="pl-11 h-12 bg-transparent border-none focus-visible:ring-0 text-base" 
          />
        </div>
        <div className="flex items-center gap-2 pr-2">
          <div className="flex items-center bg-admin-muted/40 rounded-2xl p-1 gap-1">
            <Select value={filterSegment} onValueChange={setFilterSegment}>
              <SelectTrigger className="h-10 border-none bg-transparent hover:bg-white/50 rounded-xl transition-colors min-w-[120px] font-bold text-xs uppercase tracking-wider">
                <Filter className="h-3 w-3 mr-2 opacity-40" />
                <SelectValue />
              </SelectTrigger>
              <SelectContent className="rounded-2xl border-none shadow-xl">
                <SelectItem value="all">Todos Segmentos</SelectItem>
                <SelectItem value="b2c">B2C Turistas</SelectItem>
                <SelectItem value="b2b">B2B Imersões</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <CalendarGrid
          currentMonth={currentMonth}
          setCurrentMonth={setCurrentMonth}
          selectedDate={selectedDate}
          setSelectedDate={d => { setSelectedDate(d); setSelectedProposalId(null); setDayItems([]); }}
          proposalsByDay={proposalsByDay}
        />

        <Card className="max-h-[700px] overflow-y-auto rounded-[2rem] border-admin-border/60 shadow-sm bg-white/50 backdrop-blur-sm relative">
          <CardHeader className="sticky top-0 z-10 bg-white/80 backdrop-blur-md border-b border-admin-border/40 pb-4">
            <CardTitle className="text-[10px] font-black uppercase tracking-[0.2em] text-admin-primary flex items-center gap-2">
              <MapPin className="h-3.5 w-3.5" />
              {selectedDate ? format(selectedDate, "dd 'de' MMMM", { locale: ptBR }) : "Selecione um dia"}
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            {!selectedDate ? (
              <p className="text-sm text-muted-foreground">Clique em um dia para ver os roteiros.</p>
            ) : dayProposals.length === 0 ? (
              <p className="text-sm text-muted-foreground">Nenhum roteiro neste dia.</p>
            ) : (
              dayProposals.map(p => {
                const stats = getChecklistStats(p.id);
                const isExpanded = selectedProposalId === p.id;
                const proposalDayNumber = p.start_date ? differenceInDays(selectedDate!, new Date(p.start_date)) + 1 : null;
                return (
                  <div key={p.id} className={`border rounded-[2rem] p-5 space-y-4 transition-all duration-300 ${isExpanded ? "border-admin-primary bg-admin-primary/[0.03] shadow-lg shadow-admin-primary/5" : "border-admin-border/60 bg-white hover:border-admin-primary/40 hover:bg-admin-muted/50"}`}>
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <p className="font-black text-admin-primary text-sm tracking-tight">{p.code || "Sem código"}</p>
                        {proposalDayNumber && <Badge variant="outline" className="text-[9px] font-black uppercase bg-admin-primary/5 border-admin-primary/20 text-admin-primary">Dia {proposalDayNumber}</Badge>}
                      </div>
                      <Badge
                        className={`text-[9px] font-black uppercase tracking-wider px-2 ${p.segment === "b2b" ? "bg-blue-100 text-blue-800 border-blue-200" : "bg-emerald-100 text-emerald-800 border-emerald-200"}`}
                        variant="outline"
                      >
                        {p.segment === "b2b" ? "Imersão" : "Turista"}
                      </Badge>
                    </div>
                    
                    <div className="space-y-1">
                      <p className="text-sm font-bold text-admin-primary leading-tight">{p.prospects?.name || p.title}</p>
                      {p.prospects?.company_name && <p className="text-[10px] font-bold text-muted-foreground/60 flex items-center gap-1.5"><Building2 className="h-3 w-3" /> {p.prospects.company_name}</p>}
                    </div>

                    <div className="flex items-center justify-between border-y border-admin-border/40 py-3">
                      {p.guides?.name ? (
                        <span className="text-[10px] font-bold text-muted-foreground/80 flex items-center gap-1.5"><Users className="h-3 w-3" /> {p.guides.name}</span>
                      ) : (
                        <Badge variant="outline" className="text-[9px] font-black uppercase tracking-wider bg-destructive/5 text-destructive border-destructive/20 px-2">Guia em aberto</Badge>
                      )}
                      <Button 
                        size="sm" 
                        variant="ghost" 
                        className="h-7 text-[9px] font-black uppercase tracking-widest px-3 rounded-xl bg-admin-muted hover:bg-admin-primary hover:text-white transition-all"
                        onClick={() => { setGuideProposalId(p.id); setSelectedGuideId(p.guide_id || "none"); setGuideDialogOpen(true); }}
                      >
                        {p.guides?.name ? "Trocar" : "Atribuir"}
                      </Button>
                    </div>

                    <div className="flex items-center justify-between text-[10px] font-black text-muted-foreground/40 uppercase tracking-widest">
                      <span className="flex items-center gap-1.5"><CalendarDays className="h-3 w-3" /> {p.start_date && format(new Date(p.start_date), "dd/MM")} → {p.end_date && format(new Date(p.end_date), "dd/MM")}</span>
                      <span>{p.num_people} pax</span>
                    </div>

                    <div className="space-y-2">
                      <div className="flex items-center justify-between">
                        <p className="text-[9px] font-black text-muted-foreground/40 uppercase tracking-[0.2em]">Checklist Roteiro</p>
                        <span className="text-[10px] font-black text-admin-primary tabular-nums">{stats.done}/{stats.total}</span>
                      </div>
                      <Progress value={stats.pct} className="h-1.5 bg-admin-muted rounded-full overflow-hidden" />
                    </div>

                    <Button 
                      size="sm" 
                      variant="outline" 
                      className={`w-full rounded-xl font-bold text-xs transition-all ${isExpanded ? "bg-admin-primary text-white border-none shadow-md shadow-admin-primary/20" : "border-admin-border/60 hover:bg-admin-muted"}`}
                      onClick={() => isExpanded ? setSelectedProposalId(null) : openChecklist(p.id)}
                    >
                      <CheckSquare className="h-3.5 w-3.5 mr-2" /> {isExpanded ? "Fechar checklist" : "Abrir checklist"}
                    </Button>

                    {isExpanded && (
                      <motion.div 
                        initial={{ opacity: 0, height: 0 }}
                        animate={{ opacity: 1, height: "auto" }}
                        className="border-t border-admin-border/40 pt-6 space-y-6"
                      >
                        {dayItems.length > 0 && (
                          <div className="space-y-3">
                            <p className="text-[10px] font-black text-muted-foreground/40 uppercase tracking-[0.2em]">Itinerário do Dia {proposalDayNumber}</p>
                            <div className="space-y-2">
                              {dayItems.map((item, idx) => (
                                <div key={item.id || idx} className="flex items-center gap-3 bg-white/40 border border-admin-border/20 rounded-2xl px-4 py-3 group/item">
                                  {item.start_time && <span className="font-mono text-[10px] font-bold text-admin-primary/40 min-w-[45px]">{item.start_time}</span>}
                                  <span className="font-bold text-xs text-admin-primary flex-1 truncate">{item.item_name || item.description || "—"}</span>
                                  <Badge variant="outline" className="text-[8px] font-black uppercase tracking-wider bg-admin-primary/5 border-admin-primary/10 text-admin-primary/60 shrink-0">{categoryLabel(item.category)}</Badge>
                                </div>
                              ))}
                            </div>
                          </div>
                        )}
                        <div className="space-y-4">
                          <p className="text-[10px] font-black text-muted-foreground/40 uppercase tracking-[0.2em]">{dayItems.length > 0 ? "Checklist de Apoio" : "Checklist Operacional"}</p>
                          <div className="space-y-1.5">
                            {checklist.map(t => (
                              <label key={t.id} className="flex items-center gap-3 p-3 rounded-2xl hover:bg-admin-primary/5 cursor-pointer transition-all group">
                                <Checkbox 
                                  checked={t.is_done} 
                                  onCheckedChange={() => toggleTask(t.id, t.is_done)}
                                  className="h-5 w-5 rounded-lg border-admin-border/60 data-[state=checked]:bg-admin-primary data-[state=checked]:border-admin-primary"
                                />
                                <span className={`text-xs font-medium transition-all flex-1 ${t.is_done || t.not_applicable ? "line-through text-muted-foreground/40 opacity-60" : "text-admin-primary"}`}>{t.task_label}{t.not_applicable ? " · não se aplica" : ""}</span>
                                <button type="button" onClick={(e) => { e.preventDefault(); toggleNotApplicable(t.id, !!t.not_applicable); }}
                                  className="text-[10px] uppercase tracking-widest text-muted-foreground hover:text-admin-primary" aria-label={`Marcar "${t.task_label}" como não se aplica`}>
                                  {t.not_applicable ? "Aplica" : "N/A"}
                                </button>
                              </label>
                            ))}
                          </div>
                          
                          <div className="flex gap-2 pt-2">
                            <Input 
                              placeholder="Nova tarefa operacional..." 
                              value={newTask} 
                              onChange={e => setNewTask(e.target.value)} 
                              className="h-10 bg-white/40 border-admin-border/40 rounded-xl text-xs font-medium focus-visible:ring-admin-primary/20" 
                              onKeyDown={e => e.key === "Enter" && (e.preventDefault(), addCustomTask())} 
                            />
                            <Button 
                              size="icon" 
                              variant="ghost" 
                              className="h-10 w-10 rounded-xl bg-admin-primary/10 text-admin-primary hover:bg-admin-primary hover:text-white transition-all shrink-0" 
                              onClick={addCustomTask}
                            >
                              <Plus className="h-4 w-4" />
                            </Button>
                          </div>
                        </div>
                      </motion.div>
                    )}
                  </div>
                );
              })
            )}
          </CardContent>
        </Card>
      </div>

      <Dialog open={guideDialogOpen} onOpenChange={setGuideDialogOpen}>
        <DialogContent className="sm:max-w-md rounded-[2rem] border-admin-border/60 shadow-2xl p-0 overflow-hidden">
          <div className="bg-admin-primary/5 p-6 border-b border-admin-border/40">
            <h2 className="text-xl font-black text-admin-primary tracking-tight flex items-center gap-3">
              <div className="p-2 bg-admin-primary/10 rounded-xl">
                <Users className="h-5 w-5" />
              </div>
              Atribuir Guia Especialista
            </h2>
          </div>
          
          <div className="p-6 space-y-6">
            <div className="space-y-3">
              <label className="text-[10px] font-black text-muted-foreground/60 uppercase tracking-[0.2em] ml-1">Selecione o Guia</label>
              <Select value={selectedGuideId} onValueChange={setSelectedGuideId}>
                <SelectTrigger className="h-12 rounded-2xl border-admin-border/60 bg-admin-muted/30 font-bold text-admin-primary px-4 focus:ring-admin-primary/20">
                  <SelectValue placeholder="Selecionar guia..." />
                </SelectTrigger>
                <SelectContent className="rounded-2xl border-admin-border/60 shadow-xl p-1">
                  <SelectItem value="none" className="rounded-xl font-bold text-destructive hover:bg-destructive/5">Sem guia (Remover)</SelectItem>
                  <div className="h-px bg-admin-border/20 my-1" />
                  {guides.map(g => (
                    <SelectItem key={g.id} value={g.id} className="rounded-xl font-bold text-admin-primary">
                      {g.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="flex gap-3 pt-2">
              <Button 
                variant="ghost" 
                className="flex-1 h-12 rounded-2xl font-black text-[10px] uppercase tracking-widest text-muted-foreground hover:bg-admin-muted"
                onClick={() => setGuideDialogOpen(false)}
              >
                Cancelar
              </Button>
              <Button 
                className="flex-1 h-12 rounded-2xl font-black text-[10px] uppercase tracking-widest shadow-lg shadow-admin-primary/20"
                onClick={assignGuide}
              >
                Salvar Atribuição
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}

/* ─── MAIN PAGE ─── */
export default function AdminCalendar() {
  return (
    <motion.div 
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      className="p-4 md:p-8 space-y-8 min-w-0"
    >
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-6">
        <div className="space-y-1">
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-2xl bg-admin-primary/10">
              <CalendarDays className="h-6 w-6 text-admin-primary" />
            </div>
            <h1 className="text-3xl font-black tracking-tight text-admin-primary">Calendário de viagens</h1>
          </div>
          <p className="text-muted-foreground text-sm font-medium ml-14">Viagens confirmadas (contrato assinado), com checklist operacional</p>
        </div>
      </div>

      {/* Decisão #41: saem as abas Atendimento e Vista Geral (o atendimento fica no pipeline). */}
      <RoteirosTab />
    </motion.div>
  );
}
