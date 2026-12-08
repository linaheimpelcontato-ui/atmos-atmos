// Etapa 8.4 — "Enviar para a contabilidade" (§5.8, decisão #18 item 4): monta o pacote do mês (planilha com DRE,
// lançamentos, movimentos, conciliação, pendências e documentos + notas e comprovantes renomeados + extratos) e entrega
// na pasta do Google Drive configurada ou, sem Drive, guarda um .zip para baixar. Cada envio é uma versão nova.
import { useCallback, useEffect, useState } from "react";
import { Download, ExternalLink, FolderUp, Loader2, Send } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useToast } from "@/hooks/use-toast";
import { useFinanceRole } from "@/hooks/useFinanceRole";
import { supabase } from "@/integrations/supabase/client";
import { financeApiCommand, financeApiGet, financeApiPatch, FinanceApiException } from "@/lib/financeApi";
import { sizeLabel } from "./documents";
import { todaySp } from "./payables";

export type AccountingPackageRow = {
  id: string; month: string; version: number; destination: "zip" | "drive"; storage_path: string | null;
  drive_folder_id: string | null; drive_folder_url: string | null; file_count: number; size_bytes: number | null;
  manifest: { workbook?: string; sheets?: { name: string; rows: number }[]; files?: string[]; missing?: string[] };
  created_at: string; created_by_name: string | null;
};
type Listing = {
  rows: AccountingPackageRow[];
  settings: { drive_folder_id: string | null; notes: string | null; version: number };
  drive_credentials: boolean;
};

const LABEL = "text-[10px] font-black uppercase tracking-widest text-muted-foreground";
const CARD = "rounded-2xl border border-admin-border/60 bg-white p-4 space-y-3";
const MONTHS = ["Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho", "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro"];
export const monthName = (iso: string) => `${MONTHS[Number(iso.slice(5, 7)) - 1]} de ${iso.slice(0, 4)}`;
const when = (ts: string) =>
  new Date(ts).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
const previousMonth = () => {
  const [y, m] = todaySp().slice(0, 7).split("-").map(Number);
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, "0")}`;
};
const errText = (e: unknown) => (e instanceof FinanceApiException ? e.message : (e as Error).message);

export default function AccountingPackage() {
  const { toast } = useToast();
  const { role } = useFinanceRole();
  const canSend = role === "admin" || role === "financeiro";
  const [month, setMonth] = useState(previousMonth());
  const [data, setData] = useState<Listing | null>(null);
  const [sending, setSending] = useState(false);
  const [folder, setFolder] = useState("");

  const load = useCallback(async () => {
    try {
      const d = await financeApiGet<Listing>("/accounting/packages");
      setData(d);
      setFolder(d.settings?.drive_folder_id ?? "");
    } catch (e) {
      toast({ title: "Erro ao carregar os envios", description: errText(e), variant: "destructive" });
    }
  }, [toast]);
  useEffect(() => { load(); }, [load]);

  const drive = data?.settings?.drive_folder_id ?? null;
  const send = async () => {
    if (!/^\d{4}-\d{2}$/.test(month)) return;
    setSending(true);
    try {
      const r = await financeApiCommand<AccountingPackageRow>("/accounting/packages", { month: `${month}-01` });
      const missing = r.manifest?.missing?.length ?? 0;
      toast({
        title: `${monthName(r.month)} · envio ${r.version} pronto`,
        description: (r.destination === "drive" ? "Enviado para a pasta do Drive." : "Pacote .zip pronto para baixar no histórico.") +
          (missing ? ` ${missing} arquivo(s) não encontrado(s) no arquivo privado (ver histórico).` : ""),
      });
      await load();
    } catch (e) {
      toast({ title: "Não foi possível enviar", description: errText(e), variant: "destructive" });
    } finally {
      setSending(false);
    }
  };

  const download = async (row: AccountingPackageRow) => {
    if (!row.storage_path) return;
    const { data: link, error } = await supabase.storage.from("finance-accounting").createSignedUrl(row.storage_path, 300, {
      download: `ATMOS Contabilidade ${row.month.slice(0, 7)} v${row.version}.zip`,
    });
    if (error || !link?.signedUrl) {
      toast({ title: "Link indisponível", description: error?.message, variant: "destructive" });
      return;
    }
    window.open(link.signedUrl, "_blank", "noopener,noreferrer");
  };

  const saveFolder = async () => {
    if (!data) return;
    try {
      await financeApiPatch("/accounting-settings", { expected_version: data.settings.version, drive_folder_id: folder.trim() || null });
      toast({ title: folder.trim() ? "Pasta do Drive salva" : "Sem pasta do Drive: os envios saem em .zip" });
      await load();
    } catch (e) {
      toast({ title: "Não foi possível salvar a pasta", description: errText(e), variant: "destructive" });
    }
  };

  const rows = data?.rows ?? [];
  return (
    <div className="space-y-4">
      <div className={CARD}>
        <div className="flex flex-wrap items-end gap-3">
          <div className="space-y-1">
            <Label htmlFor="acc-month" className={LABEL}>Mês</Label>
            <Input id="acc-month" type="month" value={month} onChange={e => setMonth(e.target.value)} className="w-44" />
          </div>
          {canSend && (
            <Button onClick={send} disabled={sending || !data || !/^\d{4}-\d{2}$/.test(month)}>
              {sending ? <Loader2 className="h-4 w-4 mr-1 animate-spin" /> : <Send className="h-4 w-4 mr-1" />}
              {sending ? "Montando o pacote..." : "Enviar para a contabilidade"}
            </Button>
          )}
        </div>
        <p className="text-xs text-muted-foreground" data-testid="acc-destination">
          {drive
            ? data?.drive_credentials
              ? <>Destino: pasta do Google Drive, em <b>AAAA / MM - Mês / Envio N</b>.</>
              : <span className="text-amber-700">Pasta do Drive configurada, mas falta a conta de serviço do Google no servidor: o envio será recusado até ela ser instalada.</span>
            : <>Sem pasta do Drive: o pacote sai em <b>.zip</b> para baixar aqui no histórico.</>}
          {" "}O pacote leva a planilha do mês (Resumo, DRE, Lançamentos, Movimentos, Conciliação, Pendências, Documentos), as notas e comprovantes
          renomeados e os extratos importados. Reenviar cria uma versão nova; as anteriores ficam no histórico.
        </p>
        {!canSend && <p className="text-xs text-muted-foreground">Seu perfil vê e baixa os envios; quem monta o pacote é o sócio ou o Financeiro.</p>}
      </div>

      <section className="space-y-2">
        <h3 className={LABEL}>Histórico de envios</h3>
        {rows.length === 0 ? <p className="text-xs text-muted-foreground">Nenhum envio ainda.</p> : (
          <Table className="text-xs" data-testid="acc-history">
            <TableHeader><TableRow>
              <TableHead>Mês</TableHead><TableHead>Versão</TableHead><TableHead>Enviado em</TableHead><TableHead>Por</TableHead>
              <TableHead>Destino</TableHead><TableHead>Conteúdo</TableHead><TableHead />
            </TableRow></TableHeader>
            <TableBody>
              {rows.map(r => (
                <TableRow key={r.id}>
                  <TableCell className="font-medium">{monthName(r.month)}</TableCell>
                  <TableCell>{r.version}</TableCell>
                  <TableCell>{when(r.created_at)}</TableCell>
                  <TableCell>{r.created_by_name ?? "—"}</TableCell>
                  <TableCell>{r.destination === "drive" ? "Google Drive" : `.zip${r.size_bytes ? ` · ${sizeLabel(r.size_bytes)}` : ""}`}</TableCell>
                  <TableCell>
                    {r.file_count} arquivo(s){r.manifest?.files ? ` · ${r.manifest.files.length} nota(s)/extrato(s)` : ""}
                    {(r.manifest?.missing?.length ?? 0) > 0 && (
                      <span className="block text-amber-700" title={r.manifest.missing!.join("\n")}>
                        {r.manifest.missing!.length} não encontrado(s): {r.manifest.missing!.slice(0, 2).map(n => n.split("/").pop()).join(", ")}
                        {r.manifest.missing!.length > 2 ? "…" : ""}
                      </span>
                    )}
                  </TableCell>
                  <TableCell className="text-right">
                    {r.destination === "zip"
                      ? <Button variant="outline" size="sm" onClick={() => download(r)}><Download className="h-3.5 w-3.5 mr-1" />Baixar</Button>
                      : r.drive_folder_url && (
                        <Button variant="outline" size="sm" asChild>
                          <a href={r.drive_folder_url} target="_blank" rel="noopener noreferrer"><ExternalLink className="h-3.5 w-3.5 mr-1" />Abrir no Drive</a>
                        </Button>
                      )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </section>

      {role === "admin" && data && (
        <div className={CARD}>
          <h3 className={`${LABEL} flex items-center gap-1`}><FolderUp className="h-3.5 w-3.5" />Pasta do Google Drive (só sócio)</h3>
          <div className="flex flex-wrap items-end gap-2">
            <div className="space-y-1 flex-1 min-w-64">
              <Label htmlFor="acc-folder" className="text-xs">Link ou ID da pasta "Contabilidade"</Label>
              <Input id="acc-folder" value={folder} onChange={e => setFolder(e.target.value)} placeholder="https://drive.google.com/drive/folders/..." />
            </div>
            <Button variant="outline" onClick={saveFolder}>Salvar pasta</Button>
          </div>
          <p className="text-[11px] text-muted-foreground">
            A pasta precisa estar num Drive compartilhado e compartilhada com a conta de serviço do Google (permissão de editor).
            Conta de serviço no servidor: {data.drive_credentials ? "instalada" : "não instalada"}. Vazio = envios em .zip.
          </p>
        </div>
      )}
    </div>
  );
}
