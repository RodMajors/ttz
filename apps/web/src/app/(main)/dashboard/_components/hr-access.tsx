"use client";

import { useQuery } from "@tanstack/react-query";
import { type AuthUserDto, authUserSchema, HR_ACCESS, hasAccess } from "@ttz/contracts";
import { ShieldCheck } from "lucide-react";
import type { ReactNode } from "react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Skeleton } from "@/components/ui/skeleton";
import { apiRequest } from "@/lib/api-client";

export function HrAccess({ children }: { children: (user: AuthUserDto) => ReactNode }) {
  const me = useQuery({ queryKey: ["auth", "me"], queryFn: () => apiRequest("/auth/me", authUserSchema) });
  if (me.isPending) return <Skeleton className="h-64 w-full" />;
  if (!me.data || !hasAccess(me.data, HR_ACCESS))
    return (
      <Alert variant="destructive">
        <ShieldCheck />
        <AlertTitle>{me.isError ? "无法读取成员身份" : "没有访问权限"}</AlertTitle>
        <AlertDescription>{me.error?.message ?? "此页面仅供管理员和 HR 成员使用。"}</AlertDescription>
      </Alert>
    );
  return children(me.data);
}
