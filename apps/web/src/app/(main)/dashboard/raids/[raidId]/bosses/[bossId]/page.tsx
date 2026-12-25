import type { Metadata } from "next";
import { BossContentManagementScreen } from "../../../boss-content-management-screen";

export const metadata: Metadata = { title: "Boss 内容管理 | TTZ 公会站" };

export default async function BossContentManagementPage({
  params,
}: {
  params: Promise<{ raidId: string; bossId: string }>;
}) {
  const { raidId, bossId } = await params;
  return <BossContentManagementScreen raidId={raidId} bossId={bossId} />;
}
