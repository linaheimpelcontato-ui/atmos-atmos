// Relatórios (decisão #17): abas novas (DRE gerencial, Fluxo de caixa, Resultado por projeto)
// e a tela antiga "Relatórios Consolidados" mantida como está na última aba. Etapa 8.3: Crédito CBS/IBS. Etapa 8.4: Contabilidade.
import { useSearchParams } from "react-router-dom";
import { BarChart3 } from "lucide-react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import AdminFinanceReports from "./AdminFinanceReports";
import { CashProjectionReport, ManagementDreReport, ProjectResultsReport } from "./finance/ManagementReports";
import CbsIbsReport from "./finance/CbsIbsReport";
import AccountingPackage from "./finance/AccountingPackage";

const TABS = ["dre", "fluxo", "projetos", "cbs-ibs", "contabilidade", "consolidados"] as const;

export default function AdminFinanceRelatorios() {
  const [params, setParams] = useSearchParams();
  const t = params.get("tab");
  const tab = TABS.includes(t as typeof TABS[number]) ? (t as string) : "dre";
  return (
    <div className="p-4 md:p-8 space-y-6">
      <div>
        <h1 className="flex items-center gap-2 text-2xl font-black tracking-tight text-admin-primary"><BarChart3 className="h-6 w-6" /> Relatórios</h1>
        <p className="text-sm text-muted-foreground">DRE gerencial, fluxo de caixa e resultado por projeto, com Excel, PDF e filtros salvos.</p>
      </div>
      <Tabs value={tab} onValueChange={v => setParams(v === "dre" ? {} : { tab: v }, { replace: true })}>
        <TabsList className="rounded-2xl">
          <TabsTrigger value="dre">DRE gerencial</TabsTrigger>
          <TabsTrigger value="fluxo">Fluxo de caixa</TabsTrigger>
          <TabsTrigger value="projetos">Resultado por projeto</TabsTrigger>
          <TabsTrigger value="cbs-ibs">Crédito CBS/IBS</TabsTrigger>
          <TabsTrigger value="contabilidade">Contabilidade</TabsTrigger>
          <TabsTrigger value="consolidados">Consolidados</TabsTrigger>
        </TabsList>
        <TabsContent value="dre" className="mt-4"><ManagementDreReport /></TabsContent>
        <TabsContent value="fluxo" className="mt-4"><CashProjectionReport /></TabsContent>
        <TabsContent value="projetos" className="mt-4"><ProjectResultsReport /></TabsContent>
        <TabsContent value="cbs-ibs" className="mt-4"><CbsIbsReport /></TabsContent>
        <TabsContent value="contabilidade" className="mt-4"><AccountingPackage /></TabsContent>
        <TabsContent value="consolidados" className="mt-4"><AdminFinanceReports /></TabsContent>
      </Tabs>
    </div>
  );
}
