// Cobrança e avisos (Etapa 8.5; decisão #18 item 5; §5.5/§5.9): lembrete antes da parcela com a chave Pix,
// recibo ao receber, aviso de atraso e resumo diário à equipe. Textos, dias e chave Pix são parâmetros; só o sócio
// altera. Tudo nasce desligado. Sem provedor de e-mail configurado (ambiente local) a mensagem fica "simulado".
import { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useToast } from "@/hooks/use-toast";
import { useFinanceRole } from "@/hooks/useFinanceRole";
import { financeApiCommand, financeApiGet, financeApiPatch, FinanceApiException } from "@/lib/financeApi";

type Kind = "lembrete" | "recibo" | "atraso" | "resumo" | "atendimento";
type Status = "pendente" | "enviando" | "enviado" | "simulado" | "falhou" | "ignorado";
export type BillingSettings = {
  enabled: boolean; enabled_at: string | null; pix_key: string | null; pix_key_type: string | null;
  sender_name: string; sender_email: string | null; reply_to: string | null; team_emails: string[];
  reminder_days: number[]; overdue_days: number[]; send_receipt: boolean; daily_summary: boolean;
  reminder_subject: string; reminder_body: string; receipt_subject: string; receipt_body: string;
  overdue_subject: string; overdue_body: string; summary_subject: string; version: number;
};
type Message = {
  id: string; kind: Kind; run_date: string; recipient: string | null; subject: string; body: string; status: Status;
  reason: string | null; attempts: number; created_at: string; sent_at: string | null; transaction_description: string | null;
};
type Listing = { settings: BillingSettings; rows: Message[]; counts: Partial<Record<Status, number>> | null };
type RunResult = { enabled?: boolean; created?: number; recurring_created?: number; enviado?: number; simulado?: number; falhou?: number };

export const KIND_LABEL: Record<Kind, string> = { lembrete: "Lembrete", recibo: "Recibo", atraso: "Atraso", resumo: "Resumo à equipe", atendimento: "Atendimento" };
export const STATUS_LABEL: Record<Status, string> = {
  pendente: "Na fila", enviando: "Enviando", enviado: "Enviado", simulado: "Simulado (sem provedor)", falhou: "Falhou", ignorado: "Não enviado",
};
const STATUS_TONE: Record<Status, string> = {
  pendente: "bg-slate-100 text-slate-700", enviando: "bg-slate-100 text-slate-700", enviado: "bg-emerald-50 text-emerald-800",
  simulado: "bg-sky-50 text-sky-800", falhou: "bg-red-50 text-red-800", ignorado: "bg-amber-50 text-amber-900",
};
const PIX_TYPES: Record<string, string> = { cnpj: "CNPJ", cpf: "CPF", email: "E-mail", telefone: "Telefone", aleatoria: "Chave aleatória" };
const PLACEHOLDERS = "{cliente} {valor} {vencimento} {descricao} {projeto} {pix} {dias} {data_pagamento} {falta_pagar} {data}";
const TH = "text-admin-primary/40 font-black uppercase tracking-widest text-[10px] p-3";
const LABEL = "text-[10px] font-black uppercase tracking-widest text-muted-foreground";
const CARD = "bg-white rounded-[2rem] border border-admin-border/60 shadow-sm p-6 space-y-4";
const ALL = "__all";

type Form = Omit<BillingSettings, "enabled_at" | "team_emails" | "reminder_days" | "overdue_days" | "pix_key" | "pix_key_type" | "sender_email" | "reply_to"> & {
  pix_key: string; pix_key_type: string; sender_email: string; reply_to: string; team_emails: string; reminder_days: string; overdue_days: string;
};
const toForm = (s: BillingSettings): Form => ({
  ...s, pix_key: s.pix_key ?? "", pix_key_type: s.pix_key_type ?? "", sender_email: s.sender_email ?? "", reply_to: s.reply_to ?? "",
  team_emails: s.team_emails.join(", "), reminder_days: s.reminder_days.join(", "), overdue_days: s.overdue_days.join(", "),
});
/** "3, 7" → [3, 7]; inválido → null. */
export const parseDays = (raw: string): number[] | null => {
  const parts = raw.split(/[,;\s]+/).filter(Boolean);
  if (!parts.every(p => /^\d{1,2}$/.test(p) && Number(p) <= 60)) return null;
  return [...new Set(parts.map(Number))].sort((a, b) => a - b);
};
const dateBr = (iso: string) => new Date(iso).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" });

export default function BillingTab() {
  const { toast } = useToast();
  const { role } = useFinanceRole();
  const isPartner = role === "admin";
  const canRun = role === "admin" || role === "financeiro";
  const [data, setData] = useState<Listing | null>(null);
  const [form, setForm] = useState<Form | null>(null);
  const [filters, setFilters] = useState({ kind: ALL, status: ALL });
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState<string | null>(null);

  const load = useCallback(async () => {
    const q = new URLSearchParams();
    if (filters.kind !== ALL) q.set("kind", filters.kind);
    if (filters.status !== ALL) q.set("status", filters.status);
    try {
      const d = await financeApiGet<Listing>(`/billing/messages${q.size ? `?${q}` : ""}`);
      setData(d);
      setForm(f => (f && f.version === d.settings.version ? f : toForm(d.settings)));
    } catch (e) {
      toast({ title: "Erro ao carregar a cobrança", description: (e as Error).message, variant: "destructive" });
    }
  }, [filters, toast]);
  useEffect(() => { load(); }, [load]);

  const set = <K extends keyof Form>(k: K, v: Form[K]) => setForm(f => (f ? { ...f, [k]: v } : f));

  const save = async () => {
    if (!form || !data) return;
    const reminder = parseDays(form.reminder_days), overdue = parseDays(form.overdue_days);
    if (!reminder || !overdue) { toast({ title: "Dias inválidos", description: "Use números de 0 a 60 separados por vírgula, como 3, 7.", variant: "destructive" }); return; }
    const team = form.team_emails.split(/[,;\s]+/).map(e => e.trim()).filter(Boolean);
    if (form.enabled && !form.sender_email.trim()) { toast({ title: "Informe o e-mail de envio antes de ativar", variant: "destructive" }); return; }
    if (form.enabled && !form.pix_key.trim()) {
      toast({ title: "Sem chave Pix", description: "Lembretes e avisos de atraso ficam como \"Não enviado\" até a chave ser cadastrada." });
    }
    setBusy(true);
    try {
      await financeApiPatch("/billing-settings", {
        expected_version: data.settings.version, enabled: form.enabled,
        pix_key: form.pix_key.trim() || null, pix_key_type: form.pix_key_type || null,
        sender_name: form.sender_name.trim(), sender_email: form.sender_email.trim() || null, reply_to: form.reply_to.trim() || null,
        team_emails: team, reminder_days: reminder, overdue_days: overdue, send_receipt: form.send_receipt, daily_summary: form.daily_summary,
        reminder_subject: form.reminder_subject, reminder_body: form.reminder_body, receipt_subject: form.receipt_subject, receipt_body: form.receipt_body,
        overdue_subject: form.overdue_subject, overdue_body: form.overdue_body, summary_subject: form.summary_subject,
      });
      toast({ title: "Cobrança salva" });
      setForm(null);
      await load();
    } catch (e) {
      const conflict = e instanceof FinanceApiException && e.code === "VERSION_CONFLICT";
      toast({ title: "Não foi possível salvar", description: conflict ? "Alguém alterou a cobrança. Recarreguei; refaça a mudança." : (e as Error).message, variant: "destructive" });
      if (conflict) { setForm(null); await load(); }
    } finally { setBusy(false); }
  };

  const runNow = async () => {
    setBusy(true);
    try {
      const r = await financeApiCommand<RunResult>("/billing/run", {});
      toast({
        title: r.enabled === false ? "Cobrança desligada: nenhuma mensagem gerada" : `${r.created ?? 0} mensagem(ns) gerada(s)`,
        description: `Enviadas ${r.enviado ?? 0} · simuladas ${r.simulado ?? 0} · falharam ${r.falhou ?? 0} · custos fixos criados ${r.recurring_created ?? 0}`,
      });
      await load();
    } catch (e) {
      toast({ title: "Não foi possível processar", description: (e as Error).message, variant: "destructive" });
    } finally { setBusy(false); }
  };

  if (!data || !form) return <p className="text-sm text-muted-foreground p-6">Carregando...</p>;
  const ro = !isPartner;
  const text = (k: keyof Form, label: string, rows = 0) => (
    <div className="space-y-1">
      <Label htmlFor={`bl-${k}`} className={LABEL}>{label}</Label>
      {rows
        ? <Textarea id={`bl-${k}`} rows={rows} disabled={ro} value={String(form[k])} onChange={e => set(k, e.target.value as never)} />
        : <Input id={`bl-${k}`} disabled={ro} value={String(form[k])} onChange={e => set(k, e.target.value as never)} />}
    </div>
  );

  return (
    <div className="space-y-6">
      <section className={CARD}>
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h3 className="font-black text-admin-primary uppercase tracking-tight">Cobrança e avisos por e-mail</h3>
            <p className="text-xs text-muted-foreground">Todo dia às 8h: lembrete antes da parcela com a chave Pix, aviso de atraso, recibo de cada recebimento e resumo para a equipe (vencidas e a vencer em 3 dias). Os custos fixos do mês também são gerados nessa rotina. WhatsApp fica para depois.</p>
          </div>
          <div className="flex items-center gap-2">
            <Switch id="bl-enabled" checked={form.enabled} disabled={ro} onCheckedChange={v => set("enabled", v)} />
            <Label htmlFor="bl-enabled" className="font-bold">{form.enabled ? "Ativada" : "Desligada"}</Label>
          </div>
        </div>
        {ro && <p className="text-xs rounded-xl bg-slate-50 p-3">Só o sócio altera a configuração da cobrança.</p>}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          {text("sender_name", "Nome do remetente")}
          {text("sender_email", "E-mail de envio (domínio verificado)")}
          {text("reply_to", "Responder para")}
        </div>
        <div className="grid grid-cols-1 md:grid-cols-[12rem_1fr] gap-3">
          <div className="space-y-1"><Label className={LABEL}>Tipo da chave Pix</Label>
            <Select value={form.pix_key_type || undefined} onValueChange={v => set("pix_key_type", v)} disabled={ro}>
              <SelectTrigger aria-label="Tipo da chave Pix"><SelectValue placeholder="A definir" /></SelectTrigger>
              <SelectContent>{Object.entries(PIX_TYPES).map(([k, l]) => <SelectItem key={k} value={k}>{l}</SelectItem>)}</SelectContent>
            </Select></div>
          <div className="space-y-1">
            <Label htmlFor="bl-pix_key" className={LABEL}>Chave Pix da ATMOS</Label>
            <Input id="bl-pix_key" disabled={ro} placeholder="Sem chave, lembretes e avisos de atraso não são enviados" value={form.pix_key} onChange={e => set("pix_key", e.target.value)} />
          </div>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          {text("reminder_days", "Lembrete: dias antes do vencimento")}
          {text("overdue_days", "Atraso: dias depois do vencimento")}
          {text("team_emails", "E-mails da equipe (resumo diário)")}
        </div>
        <div className="flex flex-wrap gap-6">
          <div className="flex items-center gap-2"><Switch id="bl-receipt" checked={form.send_receipt} disabled={ro} onCheckedChange={v => set("send_receipt", v)} /><Label htmlFor="bl-receipt">Recibo ao receber</Label></div>
          <div className="flex items-center gap-2"><Switch id="bl-summary" checked={form.daily_summary} disabled={ro} onCheckedChange={v => set("daily_summary", v)} /><Label htmlFor="bl-summary">Resumo diário à equipe</Label></div>
        </div>
      </section>

      <section className={CARD}>
        <div>
          <h3 className="font-black text-admin-primary uppercase tracking-tight">Textos</h3>
          <p className="text-xs text-muted-foreground">Campos que o sistema preenche: <span className="font-mono">{PLACEHOLDERS}</span></p>
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          <div className="space-y-3">{text("reminder_subject", "Lembrete · assunto")}{text("reminder_body", "Lembrete · texto", 8)}</div>
          <div className="space-y-3">{text("overdue_subject", "Atraso · assunto")}{text("overdue_body", "Atraso · texto", 8)}</div>
          <div className="space-y-3">{text("receipt_subject", "Recibo · assunto")}{text("receipt_body", "Recibo · texto", 8)}</div>
        </div>
        {text("summary_subject", "Resumo à equipe · assunto")}
        {isPartner && <div className="flex justify-end"><Button onClick={save} disabled={busy}>Salvar cobrança</Button></div>}
      </section>

      <section className={CARD}>
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h3 className="font-black text-admin-primary uppercase tracking-tight">Registro de envios</h3>
            <p className="text-xs text-muted-foreground">
              {Object.entries(data.counts ?? {}).map(([s, c]) => `${STATUS_LABEL[s as Status] ?? s}: ${c}`).join(" · ") || "Nenhuma mensagem ainda."}
            </p>
          </div>
          <div className="flex flex-wrap items-end gap-2">
            <Select value={filters.kind} onValueChange={v => setFilters(f => ({ ...f, kind: v }))}>
              <SelectTrigger aria-label="Filtrar tipo" className="w-44"><SelectValue /></SelectTrigger>
              <SelectContent><SelectItem value={ALL}>Todos os tipos</SelectItem>{Object.entries(KIND_LABEL).map(([k, l]) => <SelectItem key={k} value={k}>{l}</SelectItem>)}</SelectContent>
            </Select>
            <Select value={filters.status} onValueChange={v => setFilters(f => ({ ...f, status: v }))}>
              <SelectTrigger aria-label="Filtrar situação" className="w-52"><SelectValue /></SelectTrigger>
              <SelectContent><SelectItem value={ALL}>Todas as situações</SelectItem>{Object.entries(STATUS_LABEL).map(([k, l]) => <SelectItem key={k} value={k}>{l}</SelectItem>)}</SelectContent>
            </Select>
            {canRun && <Button variant="outline" onClick={runNow} disabled={busy}>Processar agora</Button>}
          </div>
        </div>
        <Table className="text-xs" data-testid="billing-log">
          <TableHeader><TableRow>
            <TableHead className={TH}>Gerada em</TableHead><TableHead className={TH}>Tipo</TableHead><TableHead className={TH}>Para</TableHead>
            <TableHead className={TH}>Assunto</TableHead><TableHead className={TH}>Lançamento</TableHead><TableHead className={TH}>Situação</TableHead>
          </TableRow></TableHeader>
          <TableBody>
            {data.rows.length === 0 && <TableRow><TableCell colSpan={6} className="text-center text-muted-foreground p-6">Nenhuma mensagem.</TableCell></TableRow>}
            {data.rows.map(m => (
              <TableRow key={m.id} className="cursor-pointer align-top" onClick={() => setOpen(o => (o === m.id ? null : m.id))}>
                <TableCell className="font-mono whitespace-nowrap">{dateBr(m.created_at)}</TableCell>
                <TableCell>{KIND_LABEL[m.kind]}</TableCell>
                <TableCell className="max-w-[14rem] break-words">{m.recipient ?? "—"}</TableCell>
                <TableCell>
                  <div className="font-bold">{m.subject}</div>
                  {open === m.id && <pre className="mt-2 whitespace-pre-wrap font-sans text-muted-foreground">{m.body}</pre>}
                </TableCell>
                <TableCell>{m.transaction_description ?? "—"}</TableCell>
                <TableCell>
                  <span className={`inline-block rounded-full px-2 py-0.5 font-bold ${STATUS_TONE[m.status]}`}>{STATUS_LABEL[m.status]}</span>
                  {m.reason && <div className="mt-1 text-muted-foreground">{m.reason}</div>}
                  {m.sent_at && <div className="mt-1 text-muted-foreground">{dateBr(m.sent_at)}</div>}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </section>
    </div>
  );
}
