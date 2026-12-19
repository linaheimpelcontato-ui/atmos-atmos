// "Meus projetos" (decisão #18): perfil Comercial vê só o resultado dos projetos em que é o vendedor.
import { FolderKanban } from "lucide-react";
import { useFinanceRole } from "@/hooks/useFinanceRole";
import { ProjectResultsReport } from "./finance/ManagementReports";

export default function AdminFinanceMeusProjetos() {
  const { sellerName } = useFinanceRole();
  return (
    <div className="p-4 md:p-8 space-y-6">
      <div>
        <h1 className="flex items-center gap-2 text-2xl font-black tracking-tight text-admin-primary"><FolderKanban className="h-6 w-6" /> Meus projetos</h1>
        <p className="text-sm text-muted-foreground">Resultado previsto × realizado dos projetos{sellerName ? ` vendidos por ${sellerName}` : ""}.</p>
      </div>
      <ProjectResultsReport />
    </div>
  );
}
