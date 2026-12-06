"use client";

import type { ColumnDef } from "@tanstack/react-table";
import type { guildGroupListSchema, memberListSchema } from "@ttz/contracts";
import { ChevronDown, ChevronRight, Users } from "lucide-react";
import { type ReactNode, useMemo, useState } from "react";
import type { z } from "zod";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/app-select";
import { CharacterIdentity, CharacterVerificationBadge } from "@/components/character-identity";
import { ClassAccent } from "@/components/class-accent";
import { DataTable } from "@/components/data-table";
import { GameIcon } from "@/components/game-icon";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { UserIdentity } from "@/components/user-identity";

export type MemberListItem = z.infer<typeof memberListSchema>["items"][number];
type GuildGroup = z.infer<typeof guildGroupListSchema>[number];

/** 公会成员目录：统一提供搜索、身份组/主职业筛选及表格分页。 */
export function MemberDirectory({
  members,
  groups,
  title,
  description,
  emptyDescription,
  currentUserId,
  showPrivilegeFilter = false,
  showApprovalFilter = false,
  showApprovedOnly = true,
  onShowApprovedOnlyChange,
  renderActions,
  renderCharacterActions,
}: {
  members: MemberListItem[];
  groups: GuildGroup[];
  title: string;
  description?: string;
  emptyDescription: string;
  currentUserId?: string;
  showPrivilegeFilter?: boolean;
  showApprovalFilter?: boolean;
  showApprovedOnly?: boolean;
  onShowApprovedOnlyChange?: (showApprovedOnly: boolean) => void;
  renderActions?: (member: MemberListItem) => ReactNode;
  renderCharacterActions?: (character: MemberListItem["characters"][number]) => ReactNode;
}) {
  const [search, setSearch] = useState("");
  const [groupId, setGroupId] = useState("all");
  const [classId, setClassId] = useState("all");
  const [privilege, setPrivilege] = useState("all");
  const classes = useMemo(() => {
    const options = new Map<number, { id: number; name: string; icon: string | null }>();
    for (const member of members) {
      const main = member.characters.find((character) => character.isMain);
      if (main && !options.has(main.classId)) {
        options.set(main.classId, { id: main.classId, name: main.className, icon: main.classIconUrl });
      }
    }
    return [...options.values()].sort((left, right) => left.id - right.id);
  }, [members]);
  const visibleMembers = members.filter((member) => {
    const keyword = search.trim().toLocaleLowerCase("zh-CN");
    const matchesSearch =
      !keyword ||
      [member.name, member.guildNickname, member.wxNickname, ...member.characters.map((character) => character.name)]
        .filter(Boolean)
        .some((value) => value?.toLocaleLowerCase("zh-CN").includes(keyword));
    const matchesGroup = groupId === "all" || member.groups.some((group) => group.id === groupId);
    const main = member.characters.find((character) => character.isMain);
    const matchesClass = classId === "all" || String(main?.classId ?? "") === classId;
    const matchesPrivilege = privilege === "all" || String(member.privilege) === privilege;
    const matchesApproval = !showApprovedOnly || member.approvalStatus === "APPROVED";
    return matchesSearch && matchesGroup && matchesClass && matchesPrivilege && matchesApproval;
  });

  const columns: ColumnDef<MemberListItem>[] = [
    {
      id: "member",
      accessorFn: (member) => member.name ?? member.guildNickname ?? "未设置昵称",
      header: "成员",
      cell: ({ row }) => {
        const member = row.original;
        return (
          <div className="flex items-center gap-2">
            <UserIdentity
              user={{
                id: member.id,
                name: member.name ?? member.guildNickname ?? "未设置昵称",
                avatar: member.avatar,
                mainCharacter: member.characters.find((character) => character.isMain) ?? null,
              }}
            />
            {member.id === currentUserId ? <Badge variant="secondary">本人</Badge> : null}
          </div>
        );
      },
    },
    {
      id: "mainCharacter",
      accessorFn: (member) => member.characters.find((character) => character.isMain)?.name ?? "",
      header: "主角色",
      cell: ({ row }) => {
        const main = row.original.characters.find((character) => character.isMain);
        return main ? (
          <span className="flex flex-wrap items-center gap-2">
            <CharacterIdentity character={main} />
            {main.isRetired ? (
              <Badge variant="destructive">已退役</Badge>
            ) : (
              <CharacterVerificationBadge character={main} />
            )}
          </span>
        ) : (
          <span className="text-muted-foreground">未设置</span>
        );
      },
    },
    {
      id: "characters",
      accessorFn: (member) => member.characters.length,
      header: "角色",
      enableSorting: false,
      cell: ({ row }) => {
        const { characters } = row.original;
        const expanded = row.getIsExpanded();
        const ExpandIcon = expanded ? ChevronDown : ChevronRight;
        return (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={!characters.length}
            aria-label={expanded ? "收起角色" : "展开角色"}
            onClick={(event) => {
              event.stopPropagation();
              if (row.getCanExpand()) row.toggleExpanded();
            }}
          >
            <ExpandIcon data-icon="inline-start" />
            {characters.length} 个
          </Button>
        );
      },
    },
    {
      id: "class",
      accessorFn: (member) => member.characters.find((character) => character.isMain)?.className ?? "",
      header: "主角色职业",
      cell: ({ row }) => {
        const main = row.original.characters.find((character) => character.isMain);
        return main ? <ClassAccent color={main.classColor}>{main.className}</ClassAccent> : "未设置";
      },
    },
    {
      id: "groups",
      accessorFn: (member) => member.groups.map((group) => group.name).join(" "),
      header: "身份组",
      enableSorting: false,
      cell: ({ row }) =>
        row.original.groups.length ? (
          <div className="flex flex-wrap gap-1">
            {row.original.groups.map((group) => (
              <Badge key={group.id} variant="secondary">
                {group.name}
              </Badge>
            ))}
          </div>
        ) : (
          <span className="text-muted-foreground">无</span>
        ),
    },
    {
      accessorKey: "privilege",
      header: "权限",
      cell: ({ row }) => ["成员", "管理员", "超级管理员"][row.original.privilege],
    },
  ];
  if (renderActions) {
    columns.push({
      id: "actions",
      header: "操作",
      enableSorting: false,
      enableGlobalFilter: false,
      cell: ({ row }) => renderActions(row.original),
    });
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>{title}</CardTitle>
        {description ? <CardDescription>{description}</CardDescription> : null}
        <CardAction className="flex w-full flex-wrap justify-end gap-2 lg:w-auto">
          <Input
            className="w-full sm:w-52"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="搜索成员或角色"
            aria-label="搜索成员或角色"
          />
          <Select aria-label="按身份组筛选" className="w-36" value={groupId} onValueChange={setGroupId}>
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectGroup>
                <SelectItem value="all">全部身份组</SelectItem>
                {groups.map((group) => (
                  <SelectItem key={group.id} value={group.id}>
                    {group.name}
                  </SelectItem>
                ))}
              </SelectGroup>
            </SelectContent>
          </Select>
          <Select aria-label="按主职业筛选" className="w-36" value={classId} onValueChange={setClassId}>
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectGroup>
                <SelectItem value="all">全部职业</SelectItem>
                {classes.map((gameClass) => (
                  <SelectItem key={gameClass.id} value={String(gameClass.id)} textValue={gameClass.name}>
                    <span className="flex items-center gap-2">
                      <GameIcon src={gameClass.icon} alt="" className="size-5 rounded" />
                      {gameClass.name}
                    </span>
                  </SelectItem>
                ))}
              </SelectGroup>
            </SelectContent>
          </Select>
          {showPrivilegeFilter ? (
            <Select aria-label="按权限筛选" className="w-36" value={privilege} onValueChange={setPrivilege}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectGroup>
                  <SelectItem value="all">全部权限</SelectItem>
                  <SelectItem value="0">普通成员</SelectItem>
                  <SelectItem value="1">管理员</SelectItem>
                  <SelectItem value="2">超级管理员</SelectItem>
                </SelectGroup>
              </SelectContent>
            </Select>
          ) : null}
          {showApprovalFilter && onShowApprovedOnlyChange ? (
            <label
              htmlFor="member-approval-filter"
              className="inline-flex h-8 shrink-0 cursor-pointer items-center gap-2 rounded-md border px-2.5 text-sm"
            >
              <Checkbox
                id="member-approval-filter"
                checked={showApprovedOnly}
                onCheckedChange={(checked) => onShowApprovedOnlyChange(checked === true)}
                aria-label="仅显示已审核成员"
              />
              仅显示已审核
            </label>
          ) : null}
        </CardAction>
      </CardHeader>
      <CardContent>
        {visibleMembers.length ? (
          <DataTable
            columns={columns}
            data={visibleMembers}
            getRowId={(member) => member.id}
            getRowClassName={(row) =>
              [row.original.id === currentUserId ? "bg-primary/5" : "", row.getCanExpand() ? "cursor-pointer" : ""]
                .filter(Boolean)
                .join(" ") || undefined
            }
            canExpandRow={(member) => member.characters.length > 0}
            fixedColumnWidths={
              renderActions
                ? ["22%", "24%", "8%", "10%", "15%", "9%", "12%"]
                : ["25%", "27%", "9%", "12%", "17%", "10%"]
            }
            renderSubComponent={(member) => (
              <div data-member-role-detail className="-mx-4 bg-muted/20 px-10">
                <div className="overflow-x-auto">
                  <Table className="min-w-[820px] table-fixed">
                    <colgroup>
                      <col style={{ width: renderCharacterActions ? "31%" : "35%" }} />
                      <col style={{ width: renderCharacterActions ? "13%" : "16%" }} />
                      <col style={{ width: renderCharacterActions ? "9%" : "10%" }} />
                      <col style={{ width: renderCharacterActions ? "15%" : "16%" }} />
                      <col style={{ width: "15%" }} />
                      <col style={{ width: "8%" }} />
                      {renderCharacterActions ? <col style={{ width: "9%" }} /> : null}
                    </colgroup>
                    <TableHeader>
                      <TableRow>
                        <TableHead>角色</TableHead>
                        <TableHead>状态</TableHead>
                        <TableHead>阵营</TableHead>
                        <TableHead>WCL ID</TableHead>
                        <TableHead>专精</TableHead>
                        <TableHead>装等</TableHead>
                        {renderCharacterActions ? <TableHead>验证角色</TableHead> : null}
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {member.characters.map((character) => (
                        <TableRow key={character.id}>
                          <TableCell className="px-3">
                            <div className="flex flex-wrap items-center gap-2">
                              <CharacterIdentity character={character} />
                              {character.isMain ? <Badge variant="secondary">主角色</Badge> : null}
                              {character.isRetired ? <Badge variant="destructive">已退役</Badge> : null}
                            </div>
                          </TableCell>
                          <TableCell className="px-3">
                            <CharacterVerificationBadge character={character} />
                          </TableCell>
                          <TableCell className="px-3">
                            {character.faction === 0 ? "部落" : character.faction === 1 ? "联盟" : "—"}
                          </TableCell>
                          <TableCell className="px-3 font-mono text-xs text-muted-foreground">
                            {character.wclId}
                          </TableCell>
                          <TableCell className="px-3">
                            {character.activeSpecName ? (
                              <span className="flex items-center gap-2">
                                <GameIcon
                                  src={
                                    character.availableSpecs.find((spec) => spec.name === character.activeSpecName)
                                      ?.iconUrl
                                  }
                                  alt=""
                                  className="size-5 rounded-sm"
                                />
                                {character.activeSpecName}
                              </span>
                            ) : (
                              <span className="text-muted-foreground">未设置</span>
                            )}
                          </TableCell>
                          <TableCell className="px-3">
                            {character.itemLevel ?? character.averageItemLevel ?? "—"}
                          </TableCell>
                          {renderCharacterActions ? (
                            <TableCell className="px-3">{renderCharacterActions(character)}</TableCell>
                          ) : null}
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              </div>
            )}
            bordered={false}
          />
        ) : (
          <Empty className="min-h-52 border">
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <Users />
              </EmptyMedia>
              <EmptyTitle>没有匹配的成员</EmptyTitle>
              <EmptyDescription>{emptyDescription}</EmptyDescription>
            </EmptyHeader>
          </Empty>
        )}
      </CardContent>
    </Card>
  );
}
