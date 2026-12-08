"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { type AuthUserDto, authLogoutResultSchema } from "@ttz/contracts";
import { LogOut, Settings2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { HoverCard, HoverCardContent, HoverCardTrigger } from "@/components/ui/hover-card";
import { SidebarMenu, SidebarMenuButton, SidebarMenuItem } from "@/components/ui/sidebar";
import { apiRequest } from "@/lib/api-client";
import { getInitials } from "@/lib/utils";

export function NavUser({ user }: { readonly user: AuthUserDto }) {
  const router = useRouter();
  const client = useQueryClient();
  const role = ["普通成员", "管理员", "超级管理员"][user.privilege];
  const logout = useMutation({
    mutationFn: () => apiRequest("/auth/logout", authLogoutResultSchema, { method: "POST" }),
    onSuccess: async () => {
      await client.clear();
      router.replace("/login");
      router.refresh();
    },
  });

  return (
    <SidebarMenu>
      <SidebarMenuItem>
        <HoverCard openDelay={80} closeDelay={100}>
          <HoverCardTrigger asChild>
            <Link href="/dashboard/profile">
              <SidebarMenuButton
                size="lg"
                aria-label="打开用户菜单"
                className="data-[state=open]:bg-sidebar-accent data-[state=open]:text-sidebar-accent-foreground"
              >
                <Avatar className="h-8 w-8 rounded-lg">
                  <AvatarImage src={user.avatar ?? undefined} alt={user.name} />
                  <AvatarFallback className="rounded-lg">{getInitials(user.name)}</AvatarFallback>
                </Avatar>
                <div className="grid min-w-0 flex-1 text-left text-sm leading-tight">
                  <span className="truncate font-medium">{user.name}</span>
                  <span className="truncate text-xs text-muted-foreground">{role}</span>
                </div>
              </SidebarMenuButton>
            </Link>
          </HoverCardTrigger>
          <HoverCardContent side="top" align="start" className="w-60">
            <div className="flex flex-col gap-3">
              <div className="flex items-center gap-3">
                <Avatar>
                  <AvatarImage src={user.avatar ?? undefined} alt={user.name} />
                  <AvatarFallback>{getInitials(user.name)}</AvatarFallback>
                </Avatar>
                <div className="min-w-0">
                  <p className="truncate font-medium">{user.name}</p>
                  <p className="truncate text-xs text-muted-foreground">{user.guildNickname ?? role}</p>
                </div>
              </div>
              <Button asChild variant="outline" className="justify-start">
                <Link href="/dashboard/profile">
                  <Settings2 data-icon="inline-start" />
                  个人中心
                </Link>
              </Button>
              <Button
                type="button"
                variant="destructive"
                className="justify-start"
                disabled={logout.isPending}
                onClick={() => logout.mutate()}
              >
                <LogOut data-icon="inline-start" />
                {logout.isPending ? "正在退出…" : "退出登录"}
              </Button>
              {logout.isError ? (
                <p role="alert" className="text-xs text-destructive">
                  {logout.error.message}
                </p>
              ) : null}
            </div>
          </HoverCardContent>
        </HoverCard>
      </SidebarMenuItem>
    </SidebarMenu>
  );
}
