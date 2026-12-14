import type { Metadata } from "next";
import { TacticalStrategyManagementScreen } from "../../../tactical-strategy-management-screen";

export const metadata: Metadata = { title: "战术预案内容 | TTZ 公会站" };

export default async function StrategyDetailPage({
  params,
}: {
  params: Promise<{ raidId: string; strategyId: string }>;
}) {
  const { raidId, strategyId } = await params;
  return <TacticalStrategyManagementScreen raidId={raidId} strategyId={strategyId} />;
}
