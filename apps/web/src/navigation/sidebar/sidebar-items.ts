import { type AccessRule, HR_ACCESS } from "@ttz/contracts";
import {
  BarChart3,
  CalendarDays,
  ClipboardCheck,
  FileText,
  Images,
  LayoutDashboard,
  Link2,
  type LucideIcon,
  Map as MapIcon,
  QrCode,
  ScrollText,
  Settings2,
  UserRoundCheck,
  Users,
} from "lucide-react";

export type NavBadge = "new" | "updated" | "soon";
export interface NavSubItem {
  id: string;
  title: string;
  url: string;
  icon?: LucideIcon;
  badge?: NavBadge;
  disabled?: boolean;
  newTab?: boolean;
}
interface NavItemBase extends AccessRule {
  id: string;
  title: string;
  icon?: LucideIcon;
  badge?: NavBadge;
  disabled?: boolean;
  newTab?: boolean;
}
export interface NavMainLinkItem extends NavItemBase {
  url: string;
  subItems?: never;
}
export interface NavMainParentItem extends NavItemBase {
  subItems: NavSubItem[];
}
export type NavMainItem = NavMainLinkItem | NavMainParentItem;
export interface NavGroup {
  id: number;
  label?: string;
  items: NavMainItem[];
}

export const sidebarItems: NavGroup[] = [
  {
    id: 1,
    label: "公会工作台",
    items: [
      { id: "dashboard", title: "首页", url: "/dashboard/default", icon: LayoutDashboard },
      { id: "activities", title: "活动", url: "/dashboard/activities", icon: CalendarDays },
      { id: "members", title: "成员", url: "/dashboard/members", icon: Users },
      { id: "raid-progress", title: "团本进度", url: "/dashboard/raid-progress", icon: ClipboardCheck },
      { id: "positioning", title: "站位规划", url: "/positioning", icon: MapIcon },
      {
        id: "raid-strategy-management",
        title: "团本与战术",
        url: "/dashboard/raids",
        icon: ScrollText,
        minPrivilege: 1,
      },
      { id: "attendance", title: "出勤统计", url: "/dashboard/attendance", icon: BarChart3 },
    ],
  },
  {
    id: 2,
    label: "内容与工具",
    items: [
      { id: "announcements", title: "公会公告", url: "/dashboard/announcements", icon: FileText },
      { id: "highlights", title: "首杀高光", url: "/dashboard/highlights", icon: Images },
      { id: "tools", title: "常用工具", url: "/dashboard/tools", icon: Link2 },
      { id: "system", title: "系统设置", url: "/dashboard/system", icon: Settings2, minPrivilege: 1 },
    ],
  },
  {
    id: 3,
    label: "HR",
    items: [
      { id: "recruitment", title: "招募相关", url: "/dashboard/recruitment", icon: QrCode, ...HR_ACCESS },
      { id: "approvals", title: "入会审批", url: "/dashboard/approvals", icon: UserRoundCheck, ...HR_ACCESS },
    ],
  },
];
