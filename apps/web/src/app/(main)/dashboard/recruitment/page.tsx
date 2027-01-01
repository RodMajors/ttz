import { UserRoundSearch } from "lucide-react";
import type { Metadata } from "next";
import { FeaturePreview } from "../_components/feature-preview";
import { RecruitmentSettingsScreen } from "./screen";

export const metadata: Metadata = { title: "招募相关 | TTZ 公会站" };

export default function RecruitmentSettingsPage() {
  return (
    <FeaturePreview
      icon={UserRoundSearch}
      title="招募相关"
      description="维护对外展示的 HR 微信二维码，并查看每次变更的历史。"
    >
      <RecruitmentSettingsScreen />
    </FeaturePreview>
  );
}
