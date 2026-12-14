import type { Metadata } from "next";
import { TacticalStrategyManagementScreen } from "./tactical-strategy-management-screen";

export const metadata: Metadata = { title: "团本战术 | TTZ 公会站" };

export default function RaidsPage() {
  return <TacticalStrategyManagementScreen />;
}
