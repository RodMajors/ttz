import type { Metadata } from "next";
import { Expedition } from "./_components/expedition";

export const metadata: Metadata = {
  title: "The Twilight Zone · TTZ | 伊森利恩 · 部落",
  description: "魔兽世界国服伊森利恩，部落公会 The Twilight Zone（TTZ）。认识我们的团队，和我们一起走进下一场战斗。",
};

export default function Home() {
  return <Expedition />;
}
