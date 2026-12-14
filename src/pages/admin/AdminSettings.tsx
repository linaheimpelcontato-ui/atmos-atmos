import { Settings } from "lucide-react";
import TeamTab from "@/components/admin/settings/TeamTab";
import ProposalTextsCard from "@/components/admin/settings/ProposalTextsCard";
import IncludedDefaultsCard from "@/components/admin/settings/IncludedDefaultsCard";
import TripSettingsCard from "@/components/admin/settings/TripSettingsCard";
import ReferralsCard from "@/components/admin/settings/ReferralsCard";
import ChecklistDefaultsCard from "@/components/admin/settings/ChecklistDefaultsCard";
import NotifyTemplatesCard from "@/components/admin/settings/NotifyTemplatesCard";
import ContractTemplateCard from "@/components/admin/settings/ContractTemplateCard";

export default function AdminSettings() {
  return (
    <div className="p-4 md:p-6 space-y-6">
      <div className="flex items-center gap-2">
        <Settings className="h-5 w-5 text-primary" />
        <h1 className="text-xl font-bold">Configurações</h1>
      </div>
      <TeamTab />
      <ProposalTextsCard />
      <IncludedDefaultsCard />
      <TripSettingsCard />
      <ChecklistDefaultsCard />
      <ReferralsCard />
      <NotifyTemplatesCard />
      <ContractTemplateCard />
    </div>
  );
}
