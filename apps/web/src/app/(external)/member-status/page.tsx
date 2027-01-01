import type { Metadata } from "next";
import { MemberStatus } from "./member-status";

export const metadata: Metadata = {
  title: "成员资料与审核 | The Twilight Zone",
  robots: { index: false },
};

export default function MemberStatusPage() {
  return <MemberStatus />;
}
