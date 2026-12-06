"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  authUserSchema,
  characterSummarySchema,
  characterVerificationDecisionSchema,
  memberManagementProfileSchema,
  publicMemberProfileSchema,
} from "@ttz/contracts";
import { ArrowLeft, CircleAlert, Crown, UserRound } from "lucide-react";
import Link from "next/link";
import { toast } from "sonner";
import type { z } from "zod";
import { CharacterVerificationBadge } from "@/components/character-identity";
import { ClassAccent } from "@/components/class-accent";
import { GameIcon } from "@/components/game-icon";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { apiRequest } from "@/lib/api-client";
import { getInitials } from "@/lib/utils";
import { CharacterVerificationActions, MemberManagementDialogs } from "../_components/member-management-dialogs";

type PublicMemberProfile = z.infer<typeof publicMemberProfileSchema>;

export function PublicMemberProfileScreen({ memberId }: { memberId: string }) {
  const client = useQueryClient();
  const me = useQuery({ queryKey: ["auth", "me"], queryFn: () => apiRequest("/auth/me", authUserSchema) });
  const canManageMembers = (me.data?.privilege ?? 0) >= 1;
  const publicProfile = useQuery({
    queryKey: ["public-member-profile", memberId],
    queryFn: () => apiRequest(`/members/${encodeURIComponent(memberId)}/profile`, publicMemberProfileSchema),
    enabled: me.isSuccess && !canManageMembers,
  });
  const managementProfile = useQuery({
    queryKey: ["member-management-profile", memberId],
    queryFn: () =>
      apiRequest(`/members/${encodeURIComponent(memberId)}/management-profile`, memberManagementProfileSchema),
    enabled: me.isSuccess && canManageMembers,
  });
  const profile = canManageMembers ? managementProfile : publicProfile;

  async function refreshMemberData() {
    await Promise.all([
      client.invalidateQueries({ queryKey: ["member-management-profile", memberId] }),
      client.invalidateQueries({ queryKey: ["public-member-profile", memberId] }),
      client.invalidateQueries({ queryKey: ["member-management-history", memberId] }),
      client.invalidateQueries({ queryKey: ["members"] }),
      client.invalidateQueries({ queryKey: ["members", "pending"] }),
      client.invalidateQueries({ queryKey: ["characters", "pending-verification"] }),
    ]);
  }

  async function decideCharacter(characterId: string, approved: boolean) {
    await apiRequest(`/characters/${encodeURIComponent(characterId)}/verification-decision`, characterSummarySchema, {
      method: "POST",
      body: JSON.stringify(
        characterVerificationDecisionSchema.parse({
          approved,
          note: approved ? null : "请联系管理员确认角色归属",
        }),
      ),
    });
    await refreshMemberData();
    toast.success(approved ? "角色验证已通过" : "角色验证已拒绝");
  }

  if (me.isPending || profile.isPending) {
    return (
      <div className="flex flex-col gap-4">
        <Skeleton className="h-36 w-full" />
        <Skeleton className="h-64 w-full" />
      </div>
    );
  }
  if (me.isError || profile.isError) {
    return (
      <Alert variant="destructive">
        <CircleAlert />
        <AlertTitle>无法加载成员主页</AlertTitle>
        <AlertDescription>{me.error?.message ?? profile.error?.message}</AlertDescription>
      </Alert>
    );
  }

  return (
    <ProfileContent
      profile={profile.data}
      isOwnProfile={me.data?.id === memberId}
      canManageMembers={canManageMembers}
      currentUserId={me.data.id}
      currentPrivilege={me.data.privilege}
      onDecideCharacter={decideCharacter}
    />
  );
}

function ProfileContent({
  profile,
  isOwnProfile,
  canManageMembers,
  currentUserId,
  currentPrivilege,
  onDecideCharacter,
}: {
  profile: PublicMemberProfile | z.infer<typeof memberManagementProfileSchema>;
  isOwnProfile: boolean;
  canManageMembers: boolean;
  currentUserId: string;
  currentPrivilege: number;
  onDecideCharacter: (characterId: string, approved: boolean) => Promise<void>;
}) {
  const isManagementProfile = "approvalStatus" in profile;
  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-5">
      <div className="flex flex-col gap-3">
        <Button asChild variant="ghost" className="w-fit">
          <Link href="/dashboard/members">
            <ArrowLeft data-icon="inline-start" />
            返回成员列表
          </Link>
        </Button>
        {canManageMembers ? (
          <div className="flex flex-wrap justify-end gap-2">
            <MemberManagementDialogs
              memberId={profile.id}
              memberName={profile.name}
              currentUserId={currentUserId}
              currentPrivilege={currentPrivilege}
            />
          </div>
        ) : isOwnProfile ? (
          <Button asChild variant="outline" className="self-end">
            <Link href="/dashboard/profile">编辑个人资料与角色</Link>
          </Button>
        ) : null}
      </div>
      <Card>
        <CardHeader className="flex flex-row items-center justify-end">
          <Badge variant={isManagementProfile && profile.approvalStatus !== "APPROVED" ? "secondary" : "default"}>
            {!isManagementProfile || profile.approvalStatus === "APPROVED"
              ? "TTZ 公会成员"
              : profile.approvalStatus === "PENDING"
                ? "待审核"
                : "未获成员资格"}
          </Badge>
        </CardHeader>
        <CardContent className="flex flex-wrap items-center gap-4">
          <Avatar size="lg" className="size-16!">
            <AvatarImage src={profile.avatar ?? undefined} alt="" />
            <AvatarFallback>{getInitials(profile.name)}</AvatarFallback>
          </Avatar>
          <div className="min-w-0">
            <h1 className="truncate text-2xl font-semibold tracking-tight">{profile.name}</h1>
            <p className="text-sm text-muted-foreground">TTZ 群昵称：{profile.guildNickname ?? "未设置"}</p>
            <p className="text-sm text-muted-foreground">微信名：{profile.wxNickname ?? "未设置"}</p>
          </div>
        </CardContent>
      </Card>
      <Card className="ring-0">
        <CardHeader>
          <div className="flex items-center gap-2">
            <UserRound />
            <CardTitle>角色列表</CardTitle>
          </div>
          <CardDescription>该成员当前启用的角色资料。</CardDescription>
        </CardHeader>
        <CardContent>
          {profile.characters.length ? (
            <Table className="table-fixed">
              <colgroup>
                <col style={{ width: canManageMembers ? "34%" : "40%" }} />
                <col style={{ width: canManageMembers ? "20%" : "24%" }} />
                <col style={{ width: canManageMembers ? "22%" : "25%" }} />
                <col style={{ width: canManageMembers ? "10%" : "11%" }} />
                {canManageMembers ? <col style={{ width: "14%" }} /> : null}
              </colgroup>
              <TableHeader>
                <TableRow>
                  <TableHead>角色</TableHead>
                  <TableHead>状态</TableHead>
                  <TableHead>职业与专精</TableHead>
                  <TableHead>装等</TableHead>
                  {canManageMembers ? <TableHead>验证角色</TableHead> : null}
                </TableRow>
              </TableHeader>
              <TableBody>
                {profile.characters.map((character) => (
                  <TableRow key={character.id}>
                    <TableCell>
                      <div className="flex flex-wrap items-center gap-2">
                        <GameIcon src={character.classIconUrl} alt="" className="size-8 rounded" />
                        <ClassAccent color={character.classColor}>
                          <span className="font-medium">{character.name}</span>
                        </ClassAccent>
                        {character.isMain ? (
                          <Badge variant="secondary">
                            <Crown data-icon="inline-start" />
                            主角色
                          </Badge>
                        ) : null}
                        {character.isRetired ? <Badge variant="destructive">已退役</Badge> : null}
                      </div>
                      <p className="mt-1 text-xs text-muted-foreground">
                        {character.realm}
                        {character.raceName ? ` · ${character.raceName}` : ""}
                      </p>
                    </TableCell>
                    <TableCell>
                      <CharacterVerificationBadge character={character} />
                    </TableCell>
                    <TableCell>
                      {character.className}
                      {character.activeSpecName ? ` · ${character.activeSpecName}` : ""}
                    </TableCell>
                    <TableCell>{character.itemLevel ?? character.averageItemLevel ?? "—"}</TableCell>
                    {canManageMembers ? (
                      <TableCell>
                        <CharacterVerificationActions
                          characterId={character.id}
                          verificationStatus={character.verificationStatus}
                          onDecision={(id, approved) => void onDecideCharacter(id, approved)}
                        />
                      </TableCell>
                    ) : null}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          ) : (
            <Empty className="border">
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <UserRound />
                </EmptyMedia>
                <EmptyTitle>暂无启用角色</EmptyTitle>
                <EmptyDescription>该成员尚未公开启用的游戏角色。</EmptyDescription>
              </EmptyHeader>
            </Empty>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
