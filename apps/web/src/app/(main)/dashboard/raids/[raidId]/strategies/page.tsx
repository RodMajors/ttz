import type { Metadata } from "next";
import { TacticalStrategyManagementScreen } from "../../tactical-strategy-management-screen";

export const metadata: Metadata = { title: "战术预案管理 | TTZ 公会站" };

export default async function RaidStrategiesPage({ params }: { params: Promise<{ raidId: string }> }) {
  const { raidId } = await params;
  return <TacticalStrategyManagementScreen raidId={raidId} />;
}
