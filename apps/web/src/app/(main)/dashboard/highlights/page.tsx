import type { Metadata } from "next";
import { HighlightsScreen } from "./_components/highlights-screen";

export const metadata: Metadata = { title: "首杀高光 | TTZ 公会站" };

export default function HighlightsPage() {
  return <HighlightsScreen />;
}
