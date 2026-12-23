import type { Metadata } from "next";
import { PositioningMapManagementScreen } from "./positioning-map-management-screen";

export const metadata: Metadata = { title: "站位底图管理 | TTZ 公会站" };

export default function PositioningMapsPage() {
  return <PositioningMapManagementScreen />;
}
