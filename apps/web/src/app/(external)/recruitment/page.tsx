import type { Metadata } from "next";
import { Recruitment } from "./recruitment";

export const metadata: Metadata = {
  title: "加入我们 | The Twilight Zone",
  description: "加入伊森利恩的部落公会 The Twilight Zone，先用微信扫码联系 HR，再在魔兽世界内提交公会申请。",
};

export default function RecruitmentPage() {
  return <Recruitment />;
}
