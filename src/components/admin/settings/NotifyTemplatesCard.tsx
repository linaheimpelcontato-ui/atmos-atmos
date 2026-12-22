// Decisão #60: e-mails automáticos do atendimento e da viagem (modelos, ligar/desligar, registro)
// e registro do envio ao ManyChat. Todos nascem desligados e com texto provisório "a aprovar".
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { useToast } from "@/hooks/use-toast";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any;

export type NotifyTemplate = {
  key: string; grp: string; audience: string; name: string; trigger_label: string;
  subject: string; body: string; enabled: boolean; approved: boolean; sort: number;
};

export const GROUP_LABEL: Record<string, string> = {
  antes: "Antes da venda", depois: "Depois da assinatura", participantes: "Participantes",
  viagem: "Perto e depois da viagem", equipe: "Internos (equipe)",
};

export const FIELDS = "{nome} {numero_pedido} {empresa} {link_proposta} {validade} {data_reuniao} {link_reuniao} {link_agenda} {parcelas} {roteiro} {inicio} {fim} {link_perfil} {link_ficha} {faltam} {o_que_mudou} {segmento}";

const STATUS_LABEL: Record<string, string> = {
  pendente: "Na fila", enviando: "Enviando", enviado: "Enviado", simulado: "Simulado (sem provedor)", falhou: "Falhou", ignorado: "Não enviado",
  queued: "Na fila", sending: "Enviando", sent: "Enviado", simulated: "Simulado (sem chave)", failed: "Falhou", skipped: "Contato não achado",
};

export default function NotifyTemplatesCard() {
  const { toast } = useToast();
  const qc = useQueryClient();
  const [open, setOpen] = useState<string | null>(null);
  const [draft, setDraft] = useState<{ subject: string; body: string }>({ subject: "", body: "" });

  const { data: templates = [], isLoading } = useQuery({
    queryKey: ["notify-templates"],
    queryFn: async () => {
      const { data, error } = await db.from("notify_templates").select("*").order("sort");
      if (error) throw error;
      return (data ?? []) as NotifyTemplate[];
    },
  });
  const { data: log = [] } = useQuery({
    queryKey: ["notify-log"],
    queryFn: async () => {
      const { data, error } = await db.rpc("admin_notify_log", { p_limit: 50 });
      if (error) throw error;
      return (data ?? []) as { id: string; template_key: string; recipient: string; subject: string; status: string; reason: string | null; created_at: string }[];
    },
  });
  const { data: mc = [] } = useQuery({
    queryKey: ["manychat-log"],
    queryFn: async () => {
      const { data, error } = await db.from("manychat_outbox").select("id, action, name, value, status, error, created_at, reason")
        .order("created_at", { ascending: false }).limit(50);
      if (error) throw error;
      return (data ?? []) as { id: string; action: string; name: string; value: string | null; status: string; error: string | null; created_at: string; reason: string | null }[];
    },
  });

  const save = async (key: string, patch: Partial<NotifyTemplate>) => {
    const { error } = await db.from("notify_templates").update({ ...patch, updated_at: new Date().toISOString() }).eq("key", key);
    if (error) { toast({ title: "Não foi possível salvar", description: error.message, variant: "destructive" }); return; }
    toast({ title: "Salvo" });
    qc.invalidateQueries({ queryKey: ["notify-templates"] });
  };

  const groups = Object.keys(GROUP_LABEL).map((g) => ({ g, items: templates.filter((t) => t.grp === g) })).filter((x) => x.items.length);

  return (
    <Card>
      <CardHeader><CardTitle className="text-base">E-mails automáticos e ManyChat</CardTitle></CardHeader>
      <CardContent className="space-y-4">
        <p className="text-xs text-muted-foreground">
          Saem pelo mesmo envio da cobrança (Financeiro → Configurações → Cobrança e avisos: remetente e e-mails da equipe). Todos começam
          desligados e com texto provisório: ligue só depois de a ATMOS aprovar a lista e o texto. Sem o provedor de e-mail configurado,
          ficam como "simulado". Lembrete e atraso de pagamento e recibo continuam na cobrança.
        </p>
        <p className="text-[11px] text-muted-foreground">Campos: {FIELDS}</p>
        {isLoading ? <p className="text-sm text-muted-foreground">Carregando…</p> : groups.map(({ g, items }) => (
          <div key={g} className="space-y-1">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">{GROUP_LABEL[g]}</p>
            {items.map((t) => (
              <div key={t.key} className="rounded-lg border p-2">
                <div className="flex items-center gap-2">
                  <Switch checked={t.enabled} onCheckedChange={(v) => save(t.key, { enabled: v })} aria-label={`Ligar ${t.name}`} />
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-medium truncate">{t.name}{!t.approved && <span className="ml-2 text-[10px] text-amber-700">texto a aprovar</span>}</p>
                    <p className="text-[11px] text-muted-foreground truncate">{t.trigger_label}</p>
                  </div>
                  <Button size="sm" variant="ghost" className="text-xs" onClick={() => {
                    setOpen(open === t.key ? null : t.key); setDraft({ subject: t.subject, body: t.body });
                  }}>{open === t.key ? "Fechar" : "Editar"}</Button>
                </div>
                {open === t.key && (
                  <div className="mt-2 space-y-2">
                    <Input value={draft.subject} onChange={(e) => setDraft((d) => ({ ...d, subject: e.target.value }))} aria-label="Assunto" />
                    <Textarea rows={6} value={draft.body} onChange={(e) => setDraft((d) => ({ ...d, body: e.target.value }))} aria-label="Texto" />
                    <div className="flex gap-2">
                      <Button size="sm" onClick={() => save(t.key, { subject: draft.subject, body: draft.body })}>Salvar texto</Button>
                      <Button size="sm" variant="outline" onClick={() => save(t.key, { approved: !t.approved })}>
                        {t.approved ? "Marcar como a aprovar" : "Marcar texto aprovado"}
                      </Button>
                    </div>
                  </div>
                )}
              </div>
            ))}
          </div>
        ))}

        <div className="space-y-1">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Últimos e-mails do atendimento</p>
          {log.length === 0 ? <p className="text-sm text-muted-foreground">Nenhum ainda.</p> : (
            <table className="w-full text-xs">
              <tbody>{log.map((m) => (
                <tr key={m.id} className="border-t">
                  <td className="py-1 pr-2 whitespace-nowrap">{new Date(m.created_at).toLocaleString("pt-BR")}</td>
                  <td className="pr-2">{m.subject}<br /><span className="text-muted-foreground">{m.recipient}</span></td>
                  <td className="whitespace-nowrap">{STATUS_LABEL[m.status] ?? m.status}{m.reason ? ` · ${m.reason}` : ""}</td>
                </tr>
              ))}</tbody>
            </table>
          )}
        </div>

        <div className="space-y-1">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Últimos envios ao ManyChat</p>
          <p className="text-[11px] text-muted-foreground">Precisam da chave da API do ManyChat (plano Pro) na função do financeiro. Sem ela, ficam como "simulado".</p>
          {mc.length === 0 ? <p className="text-sm text-muted-foreground">Nenhum ainda.</p> : (
            <table className="w-full text-xs">
              <tbody>{mc.map((m) => (
                <tr key={m.id} className="border-t">
                  <td className="py-1 pr-2 whitespace-nowrap">{new Date(m.created_at).toLocaleString("pt-BR")}</td>
                  <td className="pr-2">{m.action === "set_field" ? `Campo ${m.name}` : m.action === "remove_tag" ? `Tirar ${m.name}` : m.name}{m.reason ? <span className="text-muted-foreground"> · {m.reason}</span> : null}</td>
                  <td className="whitespace-nowrap">{STATUS_LABEL[m.status] ?? m.status}{m.error ? ` · ${m.error}` : ""}</td>
                </tr>
              ))}</tbody>
            </table>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
