// Relatório mensal "Crédito CBS/IBS" (§5.7, decisão #18 item 3): notas recebidas no mês (pela emissão) com o
// crédito aproveitável de cada uma e as notas emitidas pela ATMOS com o CBS/IBS destacado. Excel e PDF.
import { useCallback, useEffect, useState } from "react";
import { FileDown, FileSpreadsheet } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useToast } from "@/hooks/use-toast";
import { financeApiGet } from "@/lib/financeApi";
import { exportExcel, exportPdf, num, type ExportTable } from "./reports";
import { CREDIT_STATUS_LABEL, SUPPLIER_REGIME_LABEL, type CbsIbsCredit, type SupplierRegime } from "./documents";
import { ATMOS_REGIME_LABEL } from "./TaxTab";
import { dateBr, todaySp } from "./payables";

type Received = {
  document_id: string; kind: string; number: string | null; issue_date: string; issuer_name: string | null; amount: string | null;
  tax_base: string | null; cbs: string | null; ibs: string | null; supplier_regime: SupplierRegime | null; project_name: string | null; credit: CbsIbsCredit;
};
type Emitted = {
  document_id: string; kind: string; number: string | null; issue_date: string; amount: string | null; tax_base: string | null;
  cbs: string | null; ibs: string | null; tax_classification_code: string | null; project_name: string | null;
};
export type CbsIbsData = {
  month: string; atmos_regime: "simples_dentro" | "simples_fora" | null; cbs_rate: string | null; ibs_rate: string | null;
  received: Received[]; emitted: Emitted[];
  totals: { received_cbs: string; received_ibs: string; credit: string; to_verify: number; emitted_cbs: string; emitted_ibs: string; emitted_without_code: number };
};

const KIND: Record<string, string> = { nfse: "NFS-e", nfe: "NF-e", nfce: "NFC-e" };
const LABEL = "text-[10px] font-black uppercase tracking-widest text-muted-foreground";
const CARD = "rounded-2xl border border-admin-border/60 bg-white p-4";
const v = (x: string | null | undefined) => (x == null ? "—" : num(x));
const creditText = (c: CbsIbsCredit) => (c.status === "aproveitavel" ? num(c.amount) : CREDIT_STATUS_LABEL[c.status]);

export function cbsIbsTables(d: CbsIbsData): ExportTable[] {
  const m = `${d.month.slice(5, 7)}/${d.month.slice(0, 4)}`;
  const regime = d.atmos_regime ? ATMOS_REGIME_LABEL[d.atmos_regime] : "Regime a verificar";
  return [
    {
      title: `Crédito CBS/IBS · notas recebidas · ${m}`, subtitle: regime,
      head: ["Emissão", "Nota", "Emitente", "Regime do emitente", "Valor", "Base", "CBS", "IBS", "Crédito", "Motivo"],
      rows: d.received.map(r => [dateBr(r.issue_date), `${KIND[r.kind] ?? r.kind} ${r.number ?? ""}`.trim(), r.issuer_name ?? "—",
        r.supplier_regime ? SUPPLIER_REGIME_LABEL[r.supplier_regime] : "A verificar", v(r.amount), v(r.tax_base), v(r.cbs), v(r.ibs), creditText(r.credit), r.credit.reason ?? ""])
        .concat([["Total", "", "", "", "", "", num(d.totals.received_cbs), num(d.totals.received_ibs), num(d.totals.credit), d.totals.to_verify ? `${d.totals.to_verify} a verificar` : ""]]),
    },
    {
      title: `Notas emitidas pela ATMOS · ${m}`,
      head: ["Emissão", "Nota", "Projeto", "Valor", "Base", "CBS", "IBS", "Classificação tributária"],
      rows: d.emitted.map(r => [dateBr(r.issue_date), `${KIND[r.kind] ?? r.kind} ${r.number ?? ""}`.trim(), r.project_name ?? "—", v(r.amount), v(r.tax_base), v(r.cbs), v(r.ibs), r.tax_classification_code ?? "A verificar"])
        .concat([["Total", "", "", "", "", num(d.totals.emitted_cbs), num(d.totals.emitted_ibs), ""]]),
    },
  ];
}

export default function CbsIbsReport() {
  const { toast } = useToast();
  const [month, setMonth] = useState(todaySp().slice(0, 7));
  const [data, setData] = useState<CbsIbsData | null>(null);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    if (!/^\d{4}-\d{2}$/.test(month)) return;
    setLoading(true);
    try { setData(await financeApiGet<CbsIbsData>(`/reports/cbs-ibs?month=${month}-01`)); }
    catch (e) { toast({ title: "Erro ao carregar o relatório", description: (e as Error).message, variant: "destructive" }); }
    finally { setLoading(false); }
  }, [month, toast]);
  useEffect(() => { load(); }, [load]);

  const file = `credito-cbs-ibs-${month}`;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3">
        <div className="space-y-1"><Label htmlFor="cbs-month" className={LABEL}>Mês</Label><Input id="cbs-month" type="month" value={month} onChange={e => setMonth(e.target.value)} className="w-44" /></div>
        <div className="flex-1" />
        <Button variant="outline" size="sm" disabled={!data} onClick={() => data && exportExcel(file, cbsIbsTables(data))}><FileSpreadsheet className="h-4 w-4 mr-1" />Excel</Button>
        <Button variant="outline" size="sm" disabled={!data} onClick={() => data && exportPdf(file, cbsIbsTables(data))}><FileDown className="h-4 w-4 mr-1" />PDF</Button>
      </div>
      {loading && !data && <p className="text-sm text-muted-foreground">Carregando...</p>}
      {data && <>
        {!data.atmos_regime && <p className="text-xs rounded-xl bg-amber-50 text-amber-900 p-3" role="alert">Sem regime da ATMOS para este mês (Configurações → Impostos): o crédito fica "a verificar".</p>}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3" data-testid="cbs-ibs-totals">
          <div className={CARD}><p className={LABEL}>Regime da ATMOS</p><p className="text-sm font-bold">{data.atmos_regime ? ATMOS_REGIME_LABEL[data.atmos_regime] : "A verificar"}</p></div>
          <div className={CARD}><p className={LABEL}>Crédito aproveitável</p><p className="text-xl font-black font-mono">R$ {num(data.totals.credit)}</p>
            {data.totals.to_verify > 0 && <p className="text-[11px] text-amber-700">{data.totals.to_verify} nota(s) a verificar</p>}</div>
          <div className={CARD}><p className={LABEL}>CBS/IBS nas notas recebidas</p><p className="text-sm font-mono">CBS {num(data.totals.received_cbs)} · IBS {num(data.totals.received_ibs)}</p></div>
          <div className={CARD}><p className={LABEL}>CBS/IBS nas notas emitidas</p><p className="text-sm font-mono">CBS {num(data.totals.emitted_cbs)} · IBS {num(data.totals.emitted_ibs)}</p>
            {data.totals.emitted_without_code > 0 && <p className="text-[11px] text-amber-700">{data.totals.emitted_without_code} sem classificação tributária</p>}</div>
        </div>
        <section className="space-y-2">
          <h3 className={LABEL}>Notas recebidas</h3>
          {data.received.length === 0 ? <p className="text-xs text-muted-foreground">Nenhuma nota recebida emitida neste mês.</p> : (
            <Table className="text-xs" data-testid="cbs-ibs-received">
              <TableHeader><TableRow>
                <TableHead>Emissão</TableHead><TableHead>Nota</TableHead><TableHead>Emitente</TableHead><TableHead>Regime</TableHead>
                <TableHead className="text-right">Valor</TableHead><TableHead className="text-right">CBS</TableHead><TableHead className="text-right">IBS</TableHead><TableHead className="text-right">Crédito</TableHead>
              </TableRow></TableHeader>
              <TableBody>
                {data.received.map(r => (
                  <TableRow key={r.document_id}>
                    <TableCell>{dateBr(r.issue_date)}</TableCell>
                    <TableCell>{KIND[r.kind] ?? r.kind} {r.number ?? ""}</TableCell>
                    <TableCell>{r.issuer_name ?? "—"}{r.project_name ? <span className="block text-[10px] text-muted-foreground">{r.project_name}</span> : null}</TableCell>
                    <TableCell>{r.supplier_regime ? SUPPLIER_REGIME_LABEL[r.supplier_regime] : <span className="text-amber-700">A verificar</span>}</TableCell>
                    <TableCell className="text-right font-mono">{v(r.amount)}</TableCell>
                    <TableCell className="text-right font-mono">{v(r.cbs)}</TableCell>
                    <TableCell className="text-right font-mono">{v(r.ibs)}</TableCell>
                    <TableCell className="text-right">
                      <span className={r.credit.status === "aproveitavel" ? "font-mono font-bold" : r.credit.status === "a_verificar" ? "text-amber-700" : "text-muted-foreground"}>{creditText(r.credit)}</span>
                      {r.credit.reason && <span className="block text-[10px] text-muted-foreground">{r.credit.reason}</span>}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </section>
        <section className="space-y-2">
          <h3 className={LABEL}>Notas emitidas pela ATMOS</h3>
          {data.emitted.length === 0 ? <p className="text-xs text-muted-foreground">Nenhuma nota emitida neste mês.</p> : (
            <Table className="text-xs" data-testid="cbs-ibs-emitted">
              <TableHeader><TableRow>
                <TableHead>Emissão</TableHead><TableHead>Nota</TableHead><TableHead>Projeto</TableHead><TableHead className="text-right">Valor</TableHead>
                <TableHead className="text-right">CBS</TableHead><TableHead className="text-right">IBS</TableHead><TableHead>Classificação</TableHead>
              </TableRow></TableHeader>
              <TableBody>
                {data.emitted.map(r => (
                  <TableRow key={r.document_id}>
                    <TableCell>{dateBr(r.issue_date)}</TableCell>
                    <TableCell>{KIND[r.kind] ?? r.kind} {r.number ?? ""}</TableCell>
                    <TableCell>{r.project_name ?? "—"}</TableCell>
                    <TableCell className="text-right font-mono">{v(r.amount)}</TableCell>
                    <TableCell className="text-right font-mono">{v(r.cbs)}</TableCell>
                    <TableCell className="text-right font-mono">{v(r.ibs)}</TableCell>
                    <TableCell className={r.tax_classification_code ? "font-mono" : "text-amber-700"}>{r.tax_classification_code ?? "A verificar"}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </section>
      </>}
    </div>
  );
}
