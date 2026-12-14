import type { Metadata } from "next";
import { RaidDirectoryScreen } from "./raid-directory-screen";

export const metadata: Metadata = { title: "团本目录 | TTZ 公会站" };

export default function RaidsPage() {
  return <RaidDirectoryScreen />;
}
