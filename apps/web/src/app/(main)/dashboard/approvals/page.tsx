import { UserRoundCheck } from "lucide-react";
import type { Metadata } from "next";
import { FeaturePreview } from "../_components/feature-preview";
import { ApprovalsScreen } from "./screen";

export const metadata: Metadata = { title: "入会审批 | TTZ 公会站" };

export default function ApprovalsPage() {
  return (
    <FeaturePreview icon={UserRoundCheck} title="入会审批" description="审核新成员申请，或在已通过列表中撤销成员资格。">
      <ApprovalsScreen />
    </FeaturePreview>
  );
}
