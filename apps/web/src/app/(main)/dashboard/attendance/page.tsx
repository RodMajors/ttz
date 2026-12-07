import { ChartColumn } from "lucide-react";
import type { Metadata } from "next";
import { FeaturePreview } from "../_components/feature-preview";
import { AttendanceScreen } from "./_components/attendance-screen";
export const metadata: Metadata = { title: "出勤统计 | TTZ 公会站" };
export default function AttendancePage() {
  return (
    <FeaturePreview
      icon={ChartColumn}
      title="出勤统计"
      description="查看各团本进度的成员报名率，以及按 WCL 同难度 Boss 场次去重计算的实际出勤率。"
    >
      <AttendanceScreen />
    </FeaturePreview>
  );
}
