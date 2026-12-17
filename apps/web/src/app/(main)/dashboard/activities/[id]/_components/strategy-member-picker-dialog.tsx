"use client";

import dpsMeleeRoleIcon from "@media/roles/dps-melee.png";
import dpsRangedRoleIcon from "@media/roles/dps-ranged.png";
import healerRoleIcon from "@media/roles/healer.png";
import tankRoleIcon from "@media/roles/tank.png";
import type { ActivitySignup, Role } from "@ttz/contracts";
import { Search } from "lucide-react";
import { useMemo, useState } from "react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/app-dialog";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/app-select";
import { ClassAccent } from "@/components/class-accent";
import { GameIcon } from "@/components/game-icon";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { UserIdentity } from "@/components/user-identity";

const roleLabels: Record<Role, string> = { TANK: "坦克", HEALER: "治疗", MELEE: "近战输出", RANGED: "远程输出" };

export type ConfirmedSignup = ActivitySignup & { character: NonNullable<ActivitySignup["character"]> };

const roleIcons: Record<Role, string> = {
  TANK: tankRoleIcon.src,
  HEALER: healerRoleIcon.src,
  MELEE: dpsMeleeRoleIcon.src,
  RANGED: dpsRangedRoleIcon.src,
};

const roles: Array<{ value: "ALL" | Role; label: string }> = [
  { value: "ALL", label: "全部职责" },
  { value: "TANK", label: "坦克" },
  { value: "HEALER", label: "治疗" },
  { value: "MELEE", label: "近战输出" },
  { value: "RANGED", label: "远程输出" },
];

/** 活动战术人员选择器：搜索、职责/职业筛选，以及可滚动成员表格。 */
export function StrategyMemberPickerDialog({
  open,
  onOpenChange,
  signups,
  excludedSignupIds = [],
  onSelect,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  signups: ConfirmedSignup[];
  excludedSignupIds?: string[];
  onSelect: (signup: ConfirmedSignup) => void;
}) {
  const [search, setSearch] = useState("");
  const [role, setRole] = useState<"ALL" | Role>("ALL");
  const [classId, setClassId] = useState("ALL");
  const excluded = useMemo(() => new Set(excludedSignupIds), [excludedSignupIds]);
  const classes = useMemo(
    () =>
      [...new Map(signups.map((signup) => [signup.character.classId, signup.character.className])).entries()].sort(
        ([left], [right]) => left - right,
      ),
    [signups],
  );
  const filtered = useMemo(() => {
    const keyword = search.trim().toLocaleLowerCase();
    return signups.filter((signup) => {
      if (excluded.has(signup.id)) return false;
      if (role !== "ALL" && signup.preferredRole !== role) return false;
      if (classId !== "ALL" && String(signup.character.classId) !== classId) return false;
      if (!keyword) return true;
      const specName = signup.character.availableSpecs.find((entry) => entry.id === signup.preferredSpecId)?.name;
      return [signup.character.name, signup.character.realm, signup.memberName, signup.character.className, specName]
        .filter((value): value is string => Boolean(value))
        .some((value) => value.toLocaleLowerCase().includes(keyword));
    });
  }, [classId, excluded, role, search, signups]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] sm:max-w-4xl">
        <DialogHeader>
          <DialogTitle>选择战术成员</DialogTitle>
          <DialogDescription>选择已确认且有出战角色的成员。相同成员可以在同一个任务中重复添加。</DialogDescription>
        </DialogHeader>
        <div className="flex gap-2">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="搜索角色、服务器或用户"
              className="pl-9"
            />
          </div>
          <div className="w-32">
            <Select value={role} onValueChange={(value) => setRole(value as "ALL" | Role)}>
              <SelectTrigger aria-label="职责筛选">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectGroup>
                  {roles.map((option) => (
                    <SelectItem key={option.value} value={option.value}>
                      {option.label}
                    </SelectItem>
                  ))}
                </SelectGroup>
              </SelectContent>
            </Select>
          </div>
          <div className="w-32">
            <Select value={classId} onValueChange={setClassId}>
              <SelectTrigger aria-label="职业筛选">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectGroup>
                  <SelectItem value="ALL">全部职业</SelectItem>
                  {classes.map(([id, name]) => (
                    <SelectItem key={id} value={String(id)}>
                      {name}
                    </SelectItem>
                  ))}
                </SelectGroup>
              </SelectContent>
            </Select>
          </div>
        </div>
        <div className="max-h-[55vh] overflow-y-auto rounded-md border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>专精 / 角色</TableHead>
                <TableHead>用户</TableHead>
                <TableHead>职业</TableHead>
                <TableHead>职责</TableHead>
                <TableHead className="w-20 text-right">操作</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filtered.map((signup) => {
                const character = signup.character;
                const spec = character.availableSpecs.find((entry) => entry.id === signup.preferredSpecId);
                return (
                  <TableRow key={signup.id}>
                    <TableCell>
                      <div className="flex min-w-36 items-center gap-2">
                        <GameIcon src={spec?.iconUrl ?? character.classIconUrl} alt="" className="size-7 rounded" />
                        <div className="min-w-0">
                          <ClassAccent color={character.classColor}>
                            <span className="block truncate font-medium">{character.name}</span>
                          </ClassAccent>
                          <span className="block truncate text-xs text-muted-foreground">
                            {spec?.name ?? "未指定专精"} · {character.realm}
                          </span>
                        </div>
                      </div>
                    </TableCell>
                    <TableCell>
                      <UserIdentity user={signup.member} />
                    </TableCell>
                    <TableCell>
                      <div className="flex items-center gap-2">
                        <GameIcon src={character.classIconUrl} alt="" className="size-5 rounded" />
                        {character.className}
                      </div>
                    </TableCell>
                    <TableCell>
                      <div className="flex items-center gap-2">
                        {signup.preferredRole ? (
                          <GameIcon src={roleIcons[signup.preferredRole]} alt="" className="size-5 object-contain" />
                        ) : null}
                        {signup.preferredRole ? roleLabels[signup.preferredRole] : "未指定"}
                      </div>
                    </TableCell>
                    <TableCell className="text-right">
                      <Button
                        type="button"
                        size="sm"
                        onClick={() => {
                          onSelect(signup);
                          onOpenChange(false);
                        }}
                      >
                        选择
                      </Button>
                    </TableCell>
                  </TableRow>
                );
              })}
              {!filtered.length ? (
                <TableRow>
                  <TableCell colSpan={5} className="h-24 text-center text-muted-foreground">
                    没有符合条件的成员
                  </TableCell>
                </TableRow>
              ) : null}
            </TableBody>
          </Table>
        </div>
      </DialogContent>
    </Dialog>
  );
}
