// Projetos (§5.2, §5.3, decisão #13): contratos assinados ainda sem lançamento (inclusive os
// assinados pela Clicksign), projetos criados na assinatura e projetos manuais (pré-produção,
// evento sem proposta). Custo fixo não tem projeto.
import { useCallback, useEffect, useState } from "react";
import { AlertTriangle, Download, FolderKanban, Plus } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/hooks/use-toast";
import { financeApiCommand, financeApiGet, financeApiPatch, FinanceApiException } from "@/lib/financeApi";
import SignatureReviewDialog, { PENDING_LABELS } from "@/components/admin/finance/SignatureReviewDialog";
import { exportExcel, num } from "./finance/reports";
import ProjectResultPanel from "@/components/admin/finance/ProjectResultPanel";
import ProjectCancelDialog from "@/components/admin/finance/ProjectCancelDialog";
import { useFinanceRole } from "@/hooks/useFinanceRole";

type SignedRow = {
  proposal_id: string; code: string | null; title: string | null; segment: string | null; prospect_name: string | null;
  total: string | null; start_date: string | null; end_date: string | null; contract_signed_on: string | null;
  calculation_version: string | null; legacy_titles: number;
};
export type Project = {
  id: string; name: string; kind: "proposal" | "manual"; proposal_id: string | null; prospect_name: string | null;
  segment: string | null; start_date: string | null; end_date: string | null; status: "open" | "closed" | "cancelled";
  notes: string | null; version: number; receivable: string; payable: string; open_pendencies: number;
};
type Title = {
  id: string; type: string; description: string; amount: string; due_date: string; status: string;
  installment_number: number | null; installment_total: number | null; counterparty: string | null; estimate: boolean;
};
type Pendency = { id: string; priority: string; item: string; amount: string | null; kind: string; next_action: string | null; responsible: string | null; situation: string; code: string | null };
type ProjectDetail = Project & { titles: Title[]; pendencies: Pendency[] };

const brl = (v: string | number | null) => (v == null ? "—" : Number(v).toLocaleString("pt-BR", { style: "currency", currency: "BRL" }));
const dateBR = (d: string | null) => (d ? d.split("-").reverse().join("/") : "—");
const STATUS: Record<Project["status"], string> = { open: "Aberto", closed: "Fechado", cancelled: "Cancelado" };
const TYPE: Record<string, string> = { receivable: "A receber", payable: "A pagar", commission_in: "Comissão a receber", commission_out: "Comissão a pagar" };
const TITLE_STATUS: Record<string, string> = { pending: "Previsto", overdue: "Vencido", partial: "Parcial", paid: "Pago", cancelled: "Cancelado" };
const SITUATION: Record<string, string> = { pendente: "Pendente", previsto: "Previsto", resolvido: "Resolvido", resolvido_ressalva: "Resolvido com ressalva", resolvido_sem_nf: "Resolvido sem NF" };
const TH = "text-admin-primary/40 font-black uppercase tracking-widest text-[10px] p-4";
const CARD = "bg-white rounded-[2rem] border border-admin-border/60 shadow-sm overflow-hidden";

type FormState = { name: string; segment: string; start_date: string; end_date: string; notes: string };
const emptyForm: FormState = { name: "", segment: "none", start_date: "", end_date: "", notes: "" };

export default function AdminFinanceProjetos() {
  const { toast } = useToast();
  const [signed, setSigned] = useState<SignedRow[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);
  const [loading, setLoading] = useState(true);
  const [reviewId, setReviewId] = useState<string | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Project | null>(null);
  const [form, setForm] = useState<FormState>(emptyForm);
  const [saving, setSaving] = useState(false);
  const [detail, setDetail] = useState<ProjectDetail | null>(null);
  const [cancelId, setCancelId] = useState<string | null>(null);
  const { role } = useFinanceRole();
  const canCancel = role === "admin" || role === "financeiro";
  const readOnly = role === "contabilidade";

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [s, p] = await Promise.all([
        financeApiGet<{ rows: SignedRow[] }>("/signed-contracts"),
        financeApiGet<{ rows: Project[] }>("/projects"),
      ]);
      setSigned(s.rows ?? []);
      setProjects(p.rows ?? []);
    } catch (e) {
      toast({ title: "Erro ao carregar projetos", description: (e as Error).message, variant: "destructive" });
    } finally { setLoading(false); }
  }, [toast]);
  useEffect(() => { load(); }, [load]);

  const openDetail = async (p: Project) => {
    try {
      setDetail(await financeApiGet<ProjectDetail>(`/projects/${p.id}`));
    } catch (e) {
      toast({ title: "Erro ao abrir o projeto", description: (e as Error).message, variant: "destructive" });
    }
  };

  const openNew = () => { setEditing(null); setForm(emptyForm); setFormOpen(true); };
  const openEdit = (p: Project) => {
    setEditing(p);
    setForm({ name: p.name, segment: p.segment ?? "none", start_date: p.start_date ?? "", end_date: p.end_date ?? "", notes: p.notes ?? "" });
    setFormOpen(true);
  };

  const save = async () => {
    if (!form.name.trim()) { toast({ title: "Informe o nome do projeto", variant: "destructive" }); return; }
    if (form.start_date && form.end_date && form.end_date < form.start_date) { toast({ title: "O fim não pode ser antes do início", variant: "destructive" }); return; }
    // Projeto de proposta: só nome e observação (o resto vem da proposta).
    const body: Record<string, unknown> = editing?.kind === "proposal"
      ? { name: form.name.trim(), notes: form.notes.trim() || null }
      : {
        name: form.name.trim(), notes: form.notes.trim() || null, segment: form.segment === "none" ? null : form.segment,
        start_date: form.start_date || null, end_date: form.end_date || null,
      };
    setSaving(true);
    try {
      if (editing) await financeApiPatch(`/projects/${editing.id}`, { ...body, expected_version: editing.version });
      else await financeApiCommand("/projects", body);
      toast({ title: editing ? "Projeto atualizado" : "Projeto criado" });
      setFormOpen(false);
      load();
    } catch (e) {
      const conflict = e instanceof FinanceApiException && e.code === "VERSION_CONFLICT";
      toast({ title: "Não foi possível salvar", description: conflict ? "Alguém alterou este projeto. Recarreguei; tente de novo." : (e as Error).message, variant: "destructive" });
      load();
    } finally { setSaving(false); }
  };

  return (
    <div className="p-4 md:p-8 space-y-10">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-black text-admin-primary tracking-tight flex items-center gap-2"><FolderKanban className="h-6 w-6" /> Projetos</h1>
          <p className="text-sm text-muted-foreground">Contrato assinado vira projeto, com as contas a receber e a pagar previstas, depois que você revisa e confirma o resumo.</p>
        </div>
        {!readOnly && <Button onClick={openNew} className="rounded-xl bg-admin-primary text-white font-black text-xs uppercase tracking-widest"><Plus className="h-4 w-4 mr-1" /> Projeto manual</Button>}
      </div>

      <section className="space-y-3">
        <h2 className="text-sm font-black uppercase tracking-[0.2em] text-admin-primary/60">Contratos assinados a lançar</h2>
        <div className={CARD}>
          <Table className="w-full text-sm">
            <TableHeader>
              <TableRow className="border-b border-admin-border/60 bg-admin-muted/30">
                <TableHead className={TH}>Proposta</TableHead>
                <TableHead className={TH}>Cliente</TableHead>
                <TableHead className={TH}>Assinatura</TableHead>
                <TableHead className={TH}>Viagem</TableHead>
                <TableHead className={`${TH} text-right`}>Total</TableHead>
                <TableHead className={TH} />
              </TableRow>
            </TableHeader>
            <TableBody className="divide-y divide-admin-border/40">
              {loading ? (
                <TableRow><TableCell colSpan={6} className="text-center py-12 opacity-40 font-black text-[10px] uppercase tracking-widest">Carregando...</TableCell></TableRow>
              ) : signed.length === 0 ? (
                <TableRow><TableCell colSpan={6} className="text-center py-12 text-xs text-muted-foreground">Nenhum contrato assinado aguardando lançamento.</TableCell></TableRow>
              ) : signed.map(s => (
                <TableRow key={s.proposal_id}>
                  <TableCell className="p-4">
                    <span className="font-black text-admin-primary">{s.title || "Sem título"}</span>
                    <span className="block text-[10px] text-muted-foreground">{[s.code, s.segment?.toUpperCase()].filter(Boolean).join(" · ")}</span>
                    {s.legacy_titles > 0 && (
                      <span className="flex items-center gap-1 text-[10px] font-bold text-amber-700"><AlertTriangle className="h-3 w-3" /> {s.legacy_titles} lançamento(s) antigo(s) desta proposta precisam de revisão</span>
                    )}
                  </TableCell>
                  <TableCell className="p-4 text-xs">{s.prospect_name || <span className="text-amber-700 font-bold">A verificar</span>}</TableCell>
                  <TableCell className="p-4 text-xs">{dateBR(s.contract_signed_on)}</TableCell>
                  <TableCell className="p-4 text-xs">{dateBR(s.start_date)} a {dateBR(s.end_date)}</TableCell>
                  <TableCell className="p-4 text-right font-bold">{brl(s.total)}</TableCell>
                  <TableCell className="p-4 text-right">
                    {!readOnly && <Button size="sm" variant="outline" className="rounded-xl text-xs font-bold" onClick={() => setReviewId(s.proposal_id)}>Revisar e lançar</Button>}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </section>

      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-black uppercase tracking-[0.2em] text-admin-primary/60">Projetos</h2>
          <Button size="sm" variant="ghost" disabled={!projects.length} onClick={() => exportExcel("projetos", [{
            title: "Projetos", head: ["Projeto", "Origem", "Cliente", "Tipo", "Início", "Fim", "A receber", "A pagar", "Pendências abertas", "Situação"],
            rows: projects.map(p => [p.name, p.kind === "proposal" ? "Da proposta" : "Manual", p.prospect_name ?? "", p.segment?.toUpperCase() ?? "",
              dateBR(p.start_date), dateBR(p.end_date), num(p.receivable), num(p.payable), p.open_pendencies, STATUS[p.status] ?? p.status]),
          }])}><Download className="h-3.5 w-3.5 mr-1" /> Exportar Excel</Button>
        </div>
        <div className={CARD}>
          <Table className="w-full text-sm">
            <TableHeader>
              <TableRow className="border-b border-admin-border/60 bg-admin-muted/30">
                <TableHead className={TH}>Projeto</TableHead>
                <TableHead className={TH}>Período</TableHead>
                <TableHead className={`${TH} text-right`}>A receber</TableHead>
                <TableHead className={`${TH} text-right`}>A pagar</TableHead>
                <TableHead className={TH}>Pendências</TableHead>
                <TableHead className={TH}>Situação</TableHead>
                <TableHead className={TH} />
              </TableRow>
            </TableHeader>
            <TableBody className="divide-y divide-admin-border/40">
              {!loading && projects.length === 0 && (
                <TableRow><TableCell colSpan={7} className="text-center py-12 text-xs text-muted-foreground">Nenhum projeto ainda.</TableCell></TableRow>
              )}
              {projects.map(p => (
                <TableRow key={p.id} className="cursor-pointer hover:bg-admin-muted/20" onClick={() => openDetail(p)}>
                  <TableCell className="p-4">
                    <span className="font-black text-admin-primary">{p.name}</span>
                    <span className="block text-[10px] text-muted-foreground">{p.kind === "proposal" ? "Da proposta" : "Manual"}{p.segment ? ` · ${p.segment.toUpperCase()}` : ""}</span>
                  </TableCell>
                  <TableCell className="p-4 text-xs">{dateBR(p.start_date)} a {dateBR(p.end_date)}</TableCell>
                  <TableCell className="p-4 text-right font-bold text-emerald-700">{brl(p.receivable)}</TableCell>
                  <TableCell className="p-4 text-right font-bold text-destructive">{brl(p.payable)}</TableCell>
                  <TableCell className="p-4 text-xs">{p.open_pendencies > 0 ? <Badge variant="outline" className="bg-amber-50 text-amber-800 border-amber-100">{p.open_pendencies} aberta(s)</Badge> : "—"}</TableCell>
                  <TableCell className="p-4 text-xs">{STATUS[p.status] ?? p.status}</TableCell>
                  <TableCell className="p-4 text-right">
                    {!readOnly && <Button size="sm" variant="ghost" className="text-xs" onClick={e => { e.stopPropagation(); openEdit(p); }}>Editar</Button>}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </section>

      <SignatureReviewDialog proposalId={reviewId} open={!!reviewId} onOpenChange={o => { if (!o) setReviewId(null); }} onConfirmed={load} />

      <Dialog open={formOpen} onOpenChange={setFormOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>{editing ? "Editar projeto" : "Novo projeto manual"}</DialogTitle>
            <DialogDescription>
              {editing?.kind === "proposal" ? "Projeto criado na assinatura: datas e cliente vêm da proposta." : "Para pré-produção ou evento sem proposta. Custo fixo não entra em projeto."}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1"><Label htmlFor="pj-name">Nome</Label><Input id="pj-name" value={form.name} onChange={e => setForm(f => ({ ...f, name: e.target.value }))} /></div>
            {editing?.kind !== "proposal" && (
              <>
                <div className="space-y-1">
                  <Label>Tipo de cliente</Label>
                  <Select value={form.segment} onValueChange={v => setForm(f => ({ ...f, segment: v }))}>
                    <SelectTrigger aria-label="Tipo de cliente"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="none">A definir</SelectItem>
                      <SelectItem value="b2c">B2C</SelectItem>
                      <SelectItem value="b2b">B2B</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1"><Label htmlFor="pj-start">Início</Label><Input id="pj-start" type="date" value={form.start_date} onChange={e => setForm(f => ({ ...f, start_date: e.target.value }))} /></div>
                  <div className="space-y-1"><Label htmlFor="pj-end">Fim</Label><Input id="pj-end" type="date" value={form.end_date} onChange={e => setForm(f => ({ ...f, end_date: e.target.value }))} /></div>
                </div>
              </>
            )}
            <div className="space-y-1"><Label htmlFor="pj-notes">Observação</Label><Textarea id="pj-notes" value={form.notes} onChange={e => setForm(f => ({ ...f, notes: e.target.value }))} /></div>
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setFormOpen(false)}>Cancelar</Button>
            <Button onClick={save} disabled={saving}>{saving ? "Salvando..." : "Salvar"}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {cancelId && (
        <ProjectCancelDialog projectId={cancelId} open={!!cancelId} onOpenChange={o => { if (!o) setCancelId(null); }}
          onDone={() => { const p = projects.find(x => x.id === cancelId); load(); if (p) openDetail(p); }} />
      )}

      <Dialog open={!!detail} onOpenChange={o => { if (!o) setDetail(null); }}>
        <DialogContent className="max-w-4xl max-h-[90vh] overflow-y-auto">
          {detail && (
            <>
              <DialogHeader>
                <DialogTitle>{detail.name}</DialogTitle>
                <DialogDescription>
                  {detail.kind === "proposal" ? "Da proposta" : "Manual"} · {dateBR(detail.start_date)} a {dateBR(detail.end_date)} · {STATUS[detail.status]}
                  {" · "}A receber {brl(detail.receivable)} · A pagar {brl(detail.payable)}
                </DialogDescription>
              </DialogHeader>
              {detail.status === "open" && canCancel && (
                <div className="flex flex-wrap items-center gap-2 rounded-xl border border-red-100 bg-red-50/40 p-3 text-xs">
                  <span className="flex-1 min-w-[12rem]">Cliente desistiu ou a viagem mudou? O cancelamento (total ou parcial) cancela as contas abertas e destina o que já foi pago.</span>
                  <Button size="sm" variant="outline" className="rounded-xl text-xs font-bold text-red-700" onClick={() => setCancelId(detail.id)}>Cancelar projeto</Button>
                </div>
              )}
              {!readOnly && detail.kind === "proposal" && detail.proposal_id && detail.status === "open" && (
                <div className="flex flex-wrap items-center gap-2 rounded-xl bg-admin-muted/30 p-3 text-xs">
                  <span className="flex-1 min-w-[12rem]">Faltou alguma conta (por exemplo, parcela sem vencimento)? Abra o resumo da proposta: confirmar de novo só acrescenta o que falta.</span>
                  <Button size="sm" variant="outline" className="rounded-xl text-xs font-bold" onClick={() => { const pid = detail.proposal_id; setDetail(null); setReviewId(pid); }}>Revisar lançamentos da proposta</Button>
                </div>
              )}
              <section className="space-y-2 rounded-2xl bg-admin-muted/20 p-4">
                <ProjectResultPanel projectId={detail.id} onChanged={load} />
              </section>
              <section className="space-y-2">
                <h3 className="text-xs font-black uppercase tracking-[0.2em] text-admin-primary/70">Contas</h3>
                {detail.titles.length === 0 ? <p className="text-xs text-muted-foreground">Nenhuma conta neste projeto.</p> : (
                  <Table className="text-xs">
                    <TableHeader><TableRow>
                      <TableHead>Vencimento</TableHead><TableHead>Tipo</TableHead><TableHead>Descrição</TableHead><TableHead>Contraparte</TableHead><TableHead className="text-right">Valor</TableHead><TableHead>Status</TableHead>
                    </TableRow></TableHeader>
                    <TableBody>
                      {detail.titles.map(t => (
                        <TableRow key={t.id}>
                          <TableCell>{dateBR(t.due_date)}</TableCell>
                          <TableCell>{TYPE[t.type] ?? t.type}</TableCell>
                          <TableCell>{t.description}{t.installment_total && t.installment_total > 1 ? ` (${t.installment_number}/${t.installment_total})` : ""}{t.estimate && <Badge variant="outline" className="ml-1 text-[9px] bg-amber-50 text-amber-800 border-amber-100">Estimativa</Badge>}</TableCell>
                          <TableCell className={t.counterparty === "A verificar" ? "text-amber-700 font-bold" : ""}>{t.counterparty ?? "—"}</TableCell>
                          <TableCell className="text-right font-mono">{brl(t.amount)}</TableCell>
                          <TableCell>{TITLE_STATUS[t.status] ?? t.status}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                )}
              </section>
              <section className="space-y-2">
                <h3 className="text-xs font-black uppercase tracking-[0.2em] text-admin-primary/70">Pendências</h3>
                {detail.pendencies.length === 0 ? <p className="text-xs text-muted-foreground">Sem pendências.</p> : detail.pendencies.map(d => (
                  <div key={d.id} className="text-xs rounded-xl bg-amber-50 text-amber-900 p-2">
                    <span className="font-bold">{d.item}</span>{d.amount ? ` · ${brl(d.amount)}` : ""}
                    <span className="block text-[11px]">{d.next_action || (d.code ? PENDING_LABELS[d.code] : "")} · {SITUATION[d.situation] ?? d.situation}</span>
                  </div>
                ))}
              </section>
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
