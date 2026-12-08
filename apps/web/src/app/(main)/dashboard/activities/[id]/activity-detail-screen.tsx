"use client";

import dpsRoleIcon from "@media/roles/dps-melee.png";
import dpsRangedRoleIcon from "@media/roles/dps-ranged.png";
import healerRoleIcon from "@media/roles/healer.png";
import tankRoleIcon from "@media/roles/tank.png";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { ColumnDef } from "@tanstack/react-table";
import {
  type ActivityDetail,
  type ActivityLifecycleStatus,
  type ActivitySignup,
  activityBulkConfirmResultSchema,
  activityDetailSchema,
  activityIdResultSchema,
  characterListSchema,
  type Role,
  type SignupIntent,
  type SignupStatus,
  signupSchema,
  updateActivitySchema,
} from "@ttz/contracts";
import { formatTtzDateTime, isoToTtzDateTimeInput, minutesBetween, ttzDateTimeInputToIso } from "@ttz/time";
import {
  ArrowLeft,
  CalendarClock,
  CalendarOff,
  Check,
  CircleAlert,
  ClipboardList,
  Clock3,
  Copy,
  FileText,
  ListOrdered,
  MapPinned,
  NotebookPen,
  Pencil,
  Send,
  UserRoundPlus,
  Users,
  UsersRound,
  X,
} from "lucide-react";
import { motion } from "motion/react";
import Link from "next/link";
import { type FormEvent, type ReactNode, useEffect, useId, useRef, useState } from "react";
import { toast } from "sonner";
import type { z } from "zod";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/app-dialog";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/app-select";
import { CharacterIdentity } from "@/components/character-identity";
import { ClassAccent } from "@/components/class-accent";
import { DataTable } from "@/components/data-table";
import { GameIcon } from "@/components/game-icon";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field";
import { HoverCard, HoverCardContent, HoverCardTrigger } from "@/components/ui/hover-card";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { UserIdentity } from "@/components/user-identity";
import { apiRequest } from "@/lib/api-client";
import { useActivitySignupViewStore } from "@/stores/activity-signup-view-store";
import { ActivityRosterGuidance } from "../../_components/activity-roster-guidance";
import { ActivityScheduleFields } from "../../_components/activity-schedule-fields";
import { CharacterPicker, type CharacterPickerSelection } from "../../_components/character-picker";
import { ActivityTactics } from "./_components/activity-tactics";
import { FinalRosterGrid } from "./_components/final-roster-grid";
import { PositioningBoardLoader } from "./_components/positioning-board-loader";
import { SignupActions } from "./_components/signup-actions";
import { StrategyTeamWorkspace } from "./_components/strategy-team-workspace";

const statusLabels = {
  PENDING: "待确认",
  CONFIRMED: "已确认",
  BENCH: "替补",
  CANCELLED: "已取消",
  REJECTED: "已拒绝",
  LEAVE: "请假",
  NOT_SIGNED_UP: "未报名",
} as const;
const activityLifecycleLabels: Record<ActivityLifecycleStatus, string> = {
  DRAFT: "草稿",
  SIGNUP_OPEN: "报名中",
  PREPARATION: "战前准备中",
  GATHERING: "集合中",
  IN_PROGRESS: "进行中",
  COMPLETED: "已结束",
  CANCELLED: "已取消",
};
const activityLifecycleColors: Record<ActivityLifecycleStatus, string> = {
  DRAFT: "border-muted-foreground/30 bg-muted text-muted-foreground",
  SIGNUP_OPEN: "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
  PREPARATION: "border-sky-500/30 bg-sky-500/10 text-sky-700 dark:text-sky-300",
  GATHERING: "border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300",
  IN_PROGRESS: "border-primary/30 bg-primary/10 text-primary",
  COMPLETED: "border-muted-foreground/30 bg-muted text-muted-foreground",
  CANCELLED: "border-destructive/30 bg-destructive/10 text-destructive",
};
const roleLabels: Record<Role, string> = {
  TANK: "坦克",
  HEALER: "治疗",
  MELEE: "近战",
  RANGED: "远程",
};
const signupStatusColors: Record<ActivitySignup["status"], string> = {
  PENDING: "border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300",
  CONFIRMED: "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
  BENCH: "border-sky-500/30 bg-sky-500/10 text-sky-700 dark:text-sky-300",
  CANCELLED: "border-muted-foreground/30 bg-muted text-muted-foreground",
  REJECTED: "border-destructive/30 bg-destructive/10 text-destructive",
  LEAVE: "border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300",
};
const notSignedUpColor = "border-muted-foreground/30 bg-muted text-muted-foreground";
const absentColor = "border-destructive/30 bg-destructive/10 text-destructive";
function signupDisplayStatus(signup: ActivitySignup): string {
  if (signup.status === "CONFIRMED" && signup.signupIntent === "SUBSTITUTE") return "替补转正 · 已确认";
  if (signup.status === "CONFIRMED") return "报名 · 已确认";
  if (signup.status === "BENCH" && signup.signupIntent === "SIGNUP") return "团长安排替补";
  if (signup.status === "BENCH") return "本人报名替补";
  return statusLabels[signup.status];
}
const activityTypeLabels: Record<ActivityDetail["type"], string> = {
  raid_progress: "团本开荒",
  raid_farm: "团本 Farm",
  mythic_plus_push: "大秘境冲层",
  mythic_plus_vault: "大秘境低保",
  casual: "休闲活动",
};
type ActivityRaidTarget = NonNullable<NonNullable<ActivityDetail["raid"]>["targets"][number]>;
type SignupTableRow = {
  key: string;
  signup: ActivitySignup | null;
  userId: string;
  member: ActivitySignup["member"];
  memberName: string;
  character: ActivitySignup["character"];
  preferredRole: Role | null;
  preferredSpecId: number | null;
  groupNo: number | null;
  note: string | null;
  status: SignupStatus | "NOT_SIGNED_UP";
  signedUpAt: string;
};

function toSignupTableRow(signup: ActivitySignup): SignupTableRow {
  return {
    key: signup.id,
    signup,
    userId: signup.userId,
    member: signup.member,
    memberName: signup.memberName,
    character: signup.character,
    preferredRole: signup.preferredRole,
    preferredSpecId: signup.preferredSpecId,
    groupNo: signup.groupNo,
    note: signup.note,
    status: signup.status,
    signedUpAt: signup.signedUpAt,
  };
}

type RaidStrategyTabItem =
  | {
      key: string;
      label: string;
      kind: "block";
      blockId: string | undefined;
      orderIndex: number;
    }
  | {
      key: string;
      label: string;
      kind: "task";
      taskId: string;
      orderIndex: number;
    };

export function ActivityDetailScreen({ activityId }: { activityId: string }) {
  const client = useQueryClient();
  const queryKey = ["activity", activityId];
  const query = useQuery({
    queryKey,
    queryFn: () => apiRequest(`/activities/${encodeURIComponent(activityId)}`, activityDetailSchema),
  });
  const refresh = async () => {
    await Promise.all([client.invalidateQueries({ queryKey }), client.invalidateQueries({ queryKey: ["activities"] })]);
  };
  if (query.isPending) {
    return (
      <div className="flex flex-col gap-4">
        <Skeleton className="h-9 w-32" />
        <Skeleton className="h-56 w-full" />
        <Skeleton className="h-72 w-full" />
      </div>
    );
  }
  if (query.isError) {
    return (
      <Alert variant="destructive">
        <CircleAlert />
        <AlertTitle>无法加载活动</AlertTitle>
        <AlertDescription>{query.error.message}</AlertDescription>
      </Alert>
    );
  }
  const activity = query.data;
  return (
    <div className="flex flex-col gap-5 min-h-300">
      <Button asChild variant="ghost" className="w-fit">
        <Link href="/dashboard/activities">
          <ArrowLeft data-icon="inline-start" />
          返回活动列表
        </Link>
      </Button>
      <ActivityOverview activity={activity} onChanged={refresh} />
      <SignupPanel activity={activity} onChanged={refresh} />
      <ActivityDetailTabs activity={activity} onChanged={refresh} />
    </div>
  );
}

function ActivityDetailTabs({ activity, onChanged }: { activity: ActivityDetail; onChanged: () => Promise<void> }) {
  const finalRosterOnly = useActivitySignupViewStore((state) => state.finalRosterByActivity[activity.id] ?? false);
  const isSignupViewHydrated = useActivitySignupViewStore((state) => state.hasHydrated);
  const setFinalRosterOnly = useActivitySignupViewStore((state) => state.setFinalRosterOnly);
  useEffect(() => {
    if (!useActivitySignupViewStore.persist.hasHydrated()) {
      void useActivitySignupViewStore.persist.rehydrate();
    }
  }, []);
  const targets = activity.raid?.targets ?? [];
  const bosses = targets.reduce<ActivityRaidTarget[]>((groups, target) => {
    if (!groups.some((entry) => entry.bossId === target.bossId)) groups.push(target);
    return groups;
  }, []);
  return (
    <Tabs defaultValue="roster" className="min-w-0">
      <div className="sticky top-0 z-40 -mx-4 w-[calc(100%+2rem)] overflow-x-auto border-b bg-background/90 px-4 py-4 shadow-sm backdrop-blur-md md:-mx-6 md:w-[calc(100%+3rem)] md:px-6 [html[data-navbar-style=sticky]_&]:top-12">
        <TabsList className="mx-auto flex h-auto w-max min-w-full justify-center gap-2 rounded-none bg-transparent p-0">
          <TabsTrigger
            value="roster"
            className="h-10 flex-none gap-2 rounded-lg border border-transparent px-4 text-sm shadow-none aria-selected:border-primary/30 aria-selected:bg-primary aria-selected:text-primary-foreground aria-selected:shadow-sm"
          >
            <ClipboardList data-icon="inline-start w-20" />
            报名列表
          </TabsTrigger>
          {activity.raid ? (
            <TabsTrigger
              value="team-layout"
              className="h-10 flex-none gap-2 rounded-lg border border-transparent px-4 text-sm shadow-none aria-selected:border-primary/30 aria-selected:bg-primary aria-selected:text-primary-foreground aria-selected:shadow-sm"
            >
              <UsersRound data-icon="inline-start w-20" />
              团队分组
            </TabsTrigger>
          ) : null}
          {bosses.map((boss) => (
            <TabsTrigger
              key={boss.bossId}
              value={`boss-${boss.bossId}`}
              className="h-10 flex-none gap-2 rounded-lg border border-transparent px-3 text-sm shadow-none aria-selected:border-primary/30 aria-selected:bg-primary aria-selected:text-primary-foreground aria-selected:shadow-sm"
            >
              <GameIcon src={boss.bossIcon} className="w-20 rounded-sm object-cover" />
              <span>{boss.bossName}战术</span>
            </TabsTrigger>
          ))}
        </TabsList>
      </div>
      <TabsContent value="roster" className="min-w-0">
        <SignupRoster
          activity={activity}
          onChanged={onChanged}
          finalRosterOnly={finalRosterOnly}
          onFinalRosterOnlyChange={(value) => setFinalRosterOnly(activity.id, value)}
          isViewStateHydrated={isSignupViewHydrated}
        />
      </TabsContent>
      {activity.raid ? (
        <TabsContent value="team-layout" className="min-w-0">
          <StrategyTeamWorkspace activity={activity} onChanged={onChanged} />
        </TabsContent>
      ) : null}
      {bosses.map((boss) => {
        const bossTargets = targets.filter((target) => target.bossId === boss.bossId);
        const items = bossTargets.flatMap(raidStrategyTabItems);
        return (
          <TabsContent key={boss.bossId} value={`boss-${boss.bossId}`} className="min-w-0">
            {items.length ? (
              <BossStrategyTabs
                bossName={boss.bossName}
                items={items}
                renderContent={(item) => {
                  const target = bossTargets.find(
                    (entry) => item.key.startsWith(`block-${entry.id}-`) || item.key.startsWith(`task-${entry.id}-`),
                  );
                  return target ? (
                    <RaidStrategyItem activity={activity} target={target} item={item} onChanged={onChanged} />
                  ) : null;
                }}
              />
            ) : (
              <Empty className="min-h-48 border">
                <EmptyHeader>
                  <EmptyMedia variant="icon">
                    <Users />
                  </EmptyMedia>
                  <EmptyTitle>{boss.bossName} 暂无战术内容</EmptyTitle>
                  <EmptyDescription>该 Boss 尚未关联已发布的战术预设内容。</EmptyDescription>
                </EmptyHeader>
              </Empty>
            )}
          </TabsContent>
        );
      })}
    </Tabs>
  );
}

function BossStrategyTabs({
  bossName,
  items,
  renderContent,
}: {
  bossName: string;
  items: RaidStrategyTabItem[];
  renderContent: (item: RaidStrategyTabItem) => ReactNode;
}) {
  const id = useId();
  const [activeKey, setActiveKey] = useState(items[0]?.key ?? "");
  const triggerRefs = useRef(new Map<string, HTMLButtonElement>());
  const activeItem = items.find((item) => item.key === activeKey) ?? items[0];
  if (!activeItem) return null;

  function selectItem(item: RaidStrategyTabItem, moveFocus = false) {
    setActiveKey(item.key);
    if (moveFocus) triggerRefs.current.get(item.key)?.focus();
  }

  return (
    <section className="flex min-w-0 flex-col gap-4" aria-label={`${bossName} 战术内容`}>
      <div className="flex flex-wrap items-end justify-between gap-2 pb-3">
        <div>
          <p className="text-xs font-medium tracking-[0.16em] text-muted-foreground uppercase">Encounter playbook</p>
          <h2 className="mt-1 text-lg font-semibold tracking-tight">{`${bossName} 战术板`}</h2>
        </div>
        <Badge variant="secondary">{items.length} 项</Badge>
      </div>
      <motion.div layoutScroll className="min-w-0 overflow-x-auto px-0.5 pt-0.5 pb-3">
        <div
          role="tablist"
          aria-label={`${bossName} 战术内容`}
          className="mx-auto flex w-max min-w-full justify-center gap-2"
        >
          {items.map((item, index) => {
            const selected = item.key === activeItem.key;
            const Icon = strategyItemIcon(item);
            const triggerId = `${id}-trigger-${index}`;
            return (
              <button
                key={item.key}
                ref={(element) => {
                  if (element) triggerRefs.current.set(item.key, element);
                  else triggerRefs.current.delete(item.key);
                }}
                id={triggerId}
                type="button"
                role="tab"
                aria-selected={selected}
                aria-controls={`${id}-panel`}
                tabIndex={selected ? 0 : -1}
                onClick={() => selectItem(item)}
                onKeyDown={(event) => {
                  const currentIndex = items.findIndex((entry) => entry.key === item.key);
                  const nextIndex =
                    event.key === "ArrowRight"
                      ? (currentIndex + 1) % items.length
                      : event.key === "ArrowLeft"
                        ? (currentIndex - 1 + items.length) % items.length
                        : event.key === "Home"
                          ? 0
                          : event.key === "End"
                            ? items.length - 1
                            : -1;
                  if (nextIndex >= 0) {
                    event.preventDefault();
                    const nextItem = items[nextIndex];
                    if (nextItem) selectItem(nextItem, true);
                  }
                }}
                className="group relative inline-flex h-15 min-w-40 shrink-0 items-center gap-3 rounded border bg-card px-3 text-left shadow-sm transition-colors hover:border-primary/40 hover:shadow-md focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none aria-selected:border-primary aria-selected:bg-primary/5 aria-selected:shadow-md"
              >
                <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-muted text-muted-foreground transition-colors group-aria-selected:bg-primary group-aria-selected:text-primary-foreground">
                  <Icon className="size-5" aria-hidden="true" />
                </span>
                <span className="flex min-w-0 flex-col gap-1">
                  <span className="truncate text-sm font-semibold">{item.label}</span>
                  <span className="text-xs text-muted-foreground group-aria-selected:text-primary">
                    {strategyItemKind(item)}
                  </span>
                </span>
                {selected ? (
                  <motion.span
                    aria-hidden="true"
                    layoutId={`${id}-indicator`}
                    transition={{ duration: 0.18, ease: "easeOut" }}
                    className="pointer-events-none absolute inset-x-3 bottom-0 h-0.5 rounded-full bg-primary"
                  />
                ) : null}
              </button>
            );
          })}
        </div>
      </motion.div>
      <div
        id={`${id}-panel`}
        role="tabpanel"
        aria-labelledby={`${id}-trigger-${items.findIndex((item) => item.key === activeItem.key)}`}
        tabIndex={-1}
        className="min-w-0 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
      >
        {renderContent(activeItem)}
      </div>
    </section>
  );
}

function strategyItemIcon(item: RaidStrategyTabItem) {
  if (item.kind === "task") return ListOrdered;
  if (item.label.toLocaleLowerCase().includes("站位")) return MapPinned;
  if (item.label.toLocaleLowerCase().includes("笔记")) return NotebookPen;
  return FileText;
}

function strategyItemKind(item: RaidStrategyTabItem) {
  if (item.kind === "task") return "本场任务安排";
  if (item.label.toLocaleLowerCase().includes("站位")) return "站位预设";
  if (item.label.toLocaleLowerCase().includes("笔记")) return "战术笔记";
  return "战术预设内容";
}

function raidStrategyTabItems(target: ActivityRaidTarget): RaidStrategyTabItem[] {
  const blocks: RaidStrategyTabItem[] = target.blocks.map((block) => ({
    key: `block-${target.id}-${block.id ?? block.orderIndex}`,
    label: block.title,
    kind: "block",
    blockId: block.id,
    orderIndex: block.orderIndex,
  }));
  const tasks: RaidStrategyTabItem[] = target.tasks.map((task) => ({
    key: `task-${target.id}-${task.id}`,
    label: task.label,
    kind: "task",
    taskId: task.id,
    orderIndex: task.orderIndex,
  }));
  return [...blocks, ...tasks].sort((left, right) => left.orderIndex - right.orderIndex);
}

function RaidStrategyItem({
  activity,
  target,
  item,
  onChanged,
}: {
  activity: ActivityDetail;
  target: ActivityRaidTarget;
  item: RaidStrategyTabItem;
  onChanged: () => Promise<void>;
}) {
  if (item.kind === "task") {
    return target.snapshot?.assignmentMode === "DIRECT" ? (
      <ActivityTactics activity={activity} target={target} focusTaskId={item.taskId} onChanged={onChanged} />
    ) : (
      <ActivityTaskPlan key={item.key} activity={activity} target={target} taskId={item.taskId} />
    );
  }
  const block = target.blocks.find((entry) => entry.id === item.blockId);
  if (block?.type === "POSITIONING") {
    return (
      <PositioningBoardLoader
        activity={activity}
        target={target}
        blockId={block.id}
        title={block.title}
        onChanged={onChanged}
      />
    );
  }
  if (target.snapshot?.assignmentMode === "DIRECT" && block?.type === "NOTES") {
    return <ActivityTactics activity={activity} target={target} focusNoteId={block.id} onChanged={onChanged} />;
  }
  return (
    <Card key={item.key} className="motion-safe:animate-in motion-safe:fade-in-80 motion-safe:duration-200">
      <CardHeader>
        <CardTitle>{item.label}</CardTitle>
        <CardDescription>{target.bossName}</CardDescription>
      </CardHeader>
      <CardContent>
        {block?.markdown ? (
          <pre className="whitespace-pre-wrap font-sans text-sm leading-6">{block.markdown}</pre>
        ) : (
          <p className="text-sm text-muted-foreground">暂无内容。</p>
        )}
      </CardContent>
    </Card>
  );
}
function ActivityTaskPlan({
  activity,
  target,
  taskId,
}: {
  activity: ActivityDetail;
  target: NonNullable<NonNullable<ActivityDetail["raid"]>["targets"][number]>;
  taskId?: string;
}) {
  const sequence = target.tasks
    .filter((task) => task.kind === "SEQUENCE" && (!taskId || task.id === taskId))
    .sort((left, right) => left.orderIndex - right.orderIndex);
  const timeline = target.tasks
    .filter((task) => task.kind === "TIMELINE" && (!taskId || task.id === taskId))
    .sort((left, right) => (left.offsetMs ?? 0) - (right.offsetMs ?? 0));
  if (!sequence.length && !timeline.length) return null;
  const slots = target.snapshot?.slots ?? [];
  const renderPerson = (slotKey: string | null) => {
    if (!slotKey) return null;
    const slot = slots.find((entry) => entry.slotKey === slotKey);
    if (!slot) return slotKey;
    const signup = slot.signupId ? activity.signups.find((entry) => entry.id === slot.signupId) : undefined;
    const name = signup?.memberName ?? slot.userName;
    const character = signup?.character?.name ?? slot.characterName;
    return (
      <span>
        {slot.label}：{name ?? "未分配"}
        {character ? ` · ${character}` : ""}
      </span>
    );
  };
  return (
    <div className="grid gap-3 motion-safe:animate-in motion-safe:fade-in-80 motion-safe:duration-200 xl:grid-cols-2">
      {sequence.length ? (
        <Card className="border-dashed">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <ListOrdered className="size-4" />
              顺序任务
            </CardTitle>
            <CardDescription>按步骤编号执行；槽位绑定跟随本场快照名单。</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-2">
            {sequence.map((task) => (
              <div key={task.id} className="rounded-md border p-3">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant="secondary">{task.orderIndex + 1}</Badge>
                  <Badge variant="outline">{task.taskTypeLabel}</Badge>
                  <span className="font-medium">{task.label}</span>
                </div>
                {task.playerSpellName ? (
                  <p className="mt-1 text-sm text-muted-foreground">执行技能：{task.playerSpellName}</p>
                ) : null}
                <p className="mt-1 text-sm">主执行者：{renderPerson(task.executorSlotKey)}</p>
                {task.fallbackSlotKey ? (
                  <p className="mt-1 text-sm text-muted-foreground">后备：{renderPerson(task.fallbackSlotKey)}</p>
                ) : null}
                {task.targetSlotKey ? (
                  <p className="mt-1 text-sm text-muted-foreground">目标：{renderPerson(task.targetSlotKey)}</p>
                ) : null}
                {task.notes ? (
                  <p className="mt-2 whitespace-pre-wrap text-sm text-muted-foreground">{task.notes}</p>
                ) : null}
              </div>
            ))}
          </CardContent>
        </Card>
      ) : null}
      {timeline.length ? (
        <Card className="border-dashed">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Clock3 className="size-4" />
              战斗时间轴
            </CardTitle>
            <CardDescription>固定相对战斗开始时间；重叠任务会在保存模板时由服务端检查。</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-2">
            {timeline.map((task) => (
              <div key={task.id} className="grid grid-cols-[4rem_minmax(0,1fr)] gap-3 rounded-md border p-3">
                <Badge className="h-fit justify-center">{formatTaskOffset(task.offsetMs ?? 0)}</Badge>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant="secondary">{task.phaseLabel || task.taskTypeLabel}</Badge>
                    <span className="font-medium">{task.label}</span>
                    {task.occurrence ? (
                      <span className="text-xs text-muted-foreground">第 {task.occurrence} 次</span>
                    ) : null}
                  </div>
                  {task.encounterSpellName ? (
                    <p className="mt-1 text-sm text-muted-foreground">机制：{task.encounterSpellName}</p>
                  ) : null}
                  {task.playerSpellName ? (
                    <p className="mt-1 text-sm text-muted-foreground">技能：{task.playerSpellName}</p>
                  ) : null}
                  <p className="mt-1 text-sm">执行者：{renderPerson(task.executorSlotKey)}</p>
                  {task.fallbackSlotKey ? (
                    <p className="mt-1 text-sm text-muted-foreground">后备：{renderPerson(task.fallbackSlotKey)}</p>
                  ) : null}
                  {task.notes ? (
                    <p className="mt-2 whitespace-pre-wrap text-sm text-muted-foreground">{task.notes}</p>
                  ) : null}
                </div>
              </div>
            ))}
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}

function formatTaskOffset(offsetMs: number) {
  const seconds = Math.floor(offsetMs / 1000);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

function RoleIcon({ role }: { role: Role }) {
  const image =
    role === "TANK"
      ? tankRoleIcon
      : role === "HEALER"
        ? healerRoleIcon
        : role === "RANGED"
          ? dpsRangedRoleIcon
          : dpsRoleIcon;
  return <GameIcon src={image.src} alt={roleLabels[role]} className="size-6 shrink-0 rounded" />;
}

function ActivityOverview({ activity, onChanged }: { activity: ActivityDetail; onChanged: () => Promise<void> }) {
  const [error, setError] = useState<string>();
  const [copiedInvite, setCopiedInvite] = useState(false);
  const canContinue = activity.lifecycleStatus !== "COMPLETED" && activity.lifecycleStatus !== "CANCELLED";
  const action = useMutation({
    mutationFn: async (path: string) =>
      apiRequest(`/activities/${activity.id}/${path}`, activityIdResultSchema, {
        method: "POST",
      }),
    onSuccess: async (_result, path) => {
      await onChanged();
      const messages: Record<string, string> = {
        publish: "活动已发布",
        "close-signup": "报名已关闭",
        cancel: "活动已取消",
      };
      toast.success(messages[path] ?? "活动状态已更新");
    },
    onError: (reason) => {
      toast.error("活动操作失败", { description: reason.message });
      setError(reason.message);
    },
  });
  return (
    <div className="relative p-0 rounded-xl">
      <Card className="bg-transparent relative">
        {activity.raid?.raidBackground ? (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 rounded-xl bg-cover bg-right opacity-50"
            style={{
              backgroundImage: `url("${activity.raid.raidBackground}")`,
              maskImage: "linear-gradient(to left, black 0%, transparent 70%)",
              WebkitMaskImage: "linear-gradient(to left, black 0%, transparent 70%)",
            }}
          />
        ) : null}
        <CardHeader className="isolate overflow-hidden">
          <CardTitle className="flex flex-wrap gap-2 text-4xl">
            {activity.name}
            <Badge className={activityLifecycleColors[activity.lifecycleStatus]}>
              {activityLifecycleLabels[activity.lifecycleStatus]}
            </Badge>
            {activity.rosterLockedAt ? <Badge variant="outline">名单已锁定</Badge> : null}
          </CardTitle>
          <CardDescription className="flex items-center gap-2 ">
            {activity.typeName || activityTypeLabels[activity.type]} {"//"} 负责人{": "}
            <UserIdentity user={activity.creator} />
          </CardDescription>
          {activity.canManage ? (
            <CardAction className="flex flex-wrap justify-end gap-2">
              {(activity.status === "DRAFT" || activity.status === "PUBLISHED") && canContinue ? (
                <ActivityEditDialog activity={activity} onChanged={onChanged} />
              ) : null}
              {activity.status === "DRAFT" ? (
                <ActionConfirmButton
                  label="发布活动"
                  icon="send"
                  confirmDescription="发布后成员可以查看活动并报名。"
                  onClick={() => action.mutate("publish")}
                  pending={action.isPending}
                />
              ) : null}
              {activity.status === "PUBLISHED" && activity.lifecycleStatus === "SIGNUP_OPEN" ? (
                <ActionConfirmButton
                  label="关闭报名"
                  confirmDescription="关闭后成员将不能再提交或修改报名。"
                  onClick={() => action.mutate("close-signup")}
                  pending={action.isPending}
                />
              ) : null}
              {(activity.status === "DRAFT" || activity.status === "PUBLISHED") && canContinue ? (
                <ActionConfirmButton
                  label="取消活动"
                  destructive
                  confirmDescription="取消后活动将无法恢复，也不能继续报名或进行名单安排。"
                  onClick={() => action.mutate("cancel")}
                  pending={action.isPending}
                />
              ) : null}
            </CardAction>
          ) : null}
        </CardHeader>
        <CardContent className="flex flex-col">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
            <Info label="集合时间" value={formatDate(activity.teamUpAt)} />
            <Info label="开始时间" value={formatDate(activity.beginAt)} />
            <Info label="报名截止" value={activity.signupDeadline ? formatDate(activity.signupDeadline) : "未设置"} />
            <Info label="建议人数" value={activity.maxPlayers == null ? "不限" : `${activity.maxPlayers} 人`} />
            {activity.raid ? <Info label="团本" value={activity.raid.raidName} icon={activity.raid.raidIcon} /> : null}
          </div>
          {[
            ["坦克", activity.tankSlots],
            ["治疗", activity.healerSlots],
            ["近战", activity.meleeSlots],
            ["远程", activity.rangedSlots],
          ].some(([, count]) => count != null) ? (
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm text-muted-foreground">建议职责构成（仅展示）</span>
              {(
                [
                  ["坦克", activity.tankSlots],
                  ["治疗", activity.healerSlots],
                  ["近战", activity.meleeSlots],
                  ["远程", activity.rangedSlots],
                ] as const
              )
                .filter(([, count]) => count != null)
                .map(([label, count]) => (
                  <Badge key={label} variant="outline">
                    {label} {count}
                  </Badge>
                ))}
            </div>
          ) : null}
          {activity.description ? (
            <p className="whitespace-pre-wrap text-sm leading-6">{activity.description}</p>
          ) : null}
          {activity.passphrase ? (
            <Alert className="bg-transparent inset-0 border-none">
              <AlertTitle className="flex items-center gap-4 mb-2">
                游戏内私信进组
                <AlertDescription>复制后可直接粘贴到游戏聊天框发送。</AlertDescription>
              </AlertTitle>

              {activity.inviter ? (
                <div className="flex flex-wrap items-center gap-2">
                  <pre className="min-w-0 overflow-x-auto rounded-md bg-muted px-3 py-2 font-mono text-sm">
                    <code>{`/w ${activity.inviter.name}-${activity.inviter.realm} ${activity.passphrase}`}</code>
                  </pre>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      const message =
                        "/w " +
                        activity.inviter?.name +
                        "-" +
                        activity.inviter?.realm +
                        " 进组暗号：" +
                        activity.passphrase;
                      void navigator.clipboard
                        .writeText(message)
                        .then(() => setCopiedInvite(true))
                        .catch(() => setError("无法访问剪贴板，请手动选择并复制私信内容。"));
                    }}
                  >
                    {copiedInvite ? <Check data-icon="inline-start" /> : <Copy data-icon="inline-start" />}
                    {copiedInvite ? "已复制" : "复制私信"}
                  </Button>
                </div>
              ) : (
                <AlertDescription>进组暗号：{activity.passphrase}。活动负责人尚未设置邀请角色。</AlertDescription>
              )}
            </Alert>
          ) : null}
          {error ? (
            <Alert variant="destructive">
              <AlertTitle>操作失败</AlertTitle>
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          ) : null}
        </CardContent>
      </Card>
    </div>
  );
}

function ActivityEditDialog({ activity, onChanged }: { activity: ActivityDetail; onChanged: () => Promise<void> }) {
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string>();
  const [inviterId, setInviterId] = useState<string | null>(activity.inviter?.id ?? null);
  const [inviterSelection, setInviterSelection] = useState<CharacterPickerSelection | null>(
    activity.inviter ? { memberName: "发起邀请角色", character: activity.inviter } : null,
  );
  useEffect(() => {
    if (!open) return;
    setInviterId(activity.inviter?.id ?? null);
    setInviterSelection(activity.inviter ? { memberName: "发起邀请角色", character: activity.inviter } : null);
  }, [activity.inviter, open]);
  const durationMinutes = minutesBetween(activity.endAt, activity.beginAt);
  const mutation = useMutation({
    mutationFn: (body: z.infer<typeof updateActivitySchema>) =>
      apiRequest(`/activities/${activity.id}`, activityDetailSchema, {
        method: "PATCH",
        body: JSON.stringify(body),
      }),
    onSuccess: async () => {
      setOpen(false);
      await onChanged();
    },
    onError: (reason) => setError(reason.message),
  });
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const beginAt = localDateTimeToIso(String(data.get("beginAt") ?? ""));
    const teamUpAt = String(data.get("teamUpAt") ?? "");
    const signupDeadline = localDateTimeToIso(String(data.get("signupDeadline") ?? ""));
    const hasRosterGuidance = data.get("rosterGuidanceEnabled") === "1";
    const parsed = updateActivitySchema.safeParse({
      version: activity.version,
      name: data.get("name"),
      description: data.get("description") || undefined,
      passphrase: data.get("passphrase") || null,
      inviterId,
      beginAt,
      teamUpAt: teamUpAt ? localDateTimeToIso(teamUpAt) : undefined,
      signupDeadline,
      durationMinutes: Number(data.get("durationMinutes")),
      maxPlayers: hasRosterGuidance ? optionalNumber(data.get("maxPlayers")) : null,
      tankSlots: hasRosterGuidance ? optionalNumber(data.get("tankSlots")) : null,
      healerSlots: hasRosterGuidance ? optionalNumber(data.get("healerSlots")) : null,
      meleeSlots: hasRosterGuidance ? optionalNumber(data.get("meleeSlots")) : null,
      rangedSlots: hasRosterGuidance ? optionalNumber(data.get("rangedSlots")) : null,
    });
    if (!parsed.success) return setError(parsed.error.issues[0]?.message ?? "请检查活动信息");
    setError(undefined);
    mutation.mutate(parsed.data);
  }
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button size="sm" variant="default">
          <Pencil data-icon="inline-start" />
          编辑
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>编辑活动</DialogTitle>
          <DialogDescription>保存时会校验当前版本；若其他负责人已修改，请刷新后重试。</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit}>
          <FieldGroup>
            <Field>
              <FieldLabel htmlFor="edit-name">活动名称</FieldLabel>
              <Input id="edit-name" name="name" defaultValue={activity.name} required />
            </Field>
            <ActivityScheduleFields
              key={`${activity.id}-${activity.version}-${open}`}
              initialBeginAt={toLocal(activity.beginAt)}
              initialSignupDeadline={activity.signupDeadline ? toLocal(activity.signupDeadline) : ""}
              initialTeamUpAt={toLocal(activity.teamUpAt)}
              initialDurationMinutes={durationMinutes}
            />
            <ActivityRosterGuidance
              key={`${activity.id}-${activity.version}-${open}-guidance`}
              initialMaxPlayers={activity.maxPlayers}
              initialTankSlots={activity.tankSlots}
              initialHealerSlots={activity.healerSlots}
              initialMeleeSlots={activity.meleeSlots}
              initialRangedSlots={activity.rangedSlots}
            />
            <div className="grid gap-4 sm:grid-cols-2">
              <Field>
                <FieldLabel htmlFor="edit-passphrase">进组暗号 / 语音频道</FieldLabel>
                <Input
                  id="edit-passphrase"
                  name="passphrase"
                  defaultValue={activity.passphrase ?? ""}
                  maxLength={255}
                />
              </Field>
              <Field>
                <FieldLabel htmlFor="edit-inviter">发起邀请角色</FieldLabel>
                <CharacterPicker
                  id="edit-inviter"
                  value={inviterId}
                  initialSelection={inviterSelection}
                  onChange={(selection) => {
                    setInviterSelection(selection);
                    setInviterId(selection?.character.id ?? null);
                  }}
                />
              </Field>
            </div>
            <Field>
              <FieldLabel htmlFor="edit-description">说明</FieldLabel>
              <Textarea
                id="edit-description"
                name="description"
                defaultValue={activity.description ?? ""}
                maxLength={10_000}
              />
              <FieldDescription>站位和团本准备事项由后续模板功能承载。</FieldDescription>
            </Field>
            {error ? (
              <Alert variant="destructive">
                <AlertTitle>无法保存活动</AlertTitle>
                <AlertDescription>{error}</AlertDescription>
              </Alert>
            ) : null}
          </FieldGroup>
          <DialogFooter className="mt-4">
            <Button type="submit" disabled={mutation.isPending}>
              {mutation.isPending ? <Spinner data-icon="inline-start" /> : <Pencil data-icon="inline-start" />}
              保存修改
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function SignupPanel({ activity, onChanged }: { activity: ActivityDetail; onChanged: () => Promise<void> }) {
  const signup = activity.mySignup;
  const active = signup && !["CANCELLED", "REJECTED"].includes(signup.status);
  const [dialogIntent, setDialogIntent] = useState<SignupIntent | null>(null);
  if (!activity.canSignup && !activity.canChangeMySignup && !active) return null;
  const spec = signup?.character?.availableSpecs.find((entry) => entry.id === signup.preferredSpecId);

  return (
    <section className="relative overflow-hidden rounded-xl border bg-card shadow-sm">
      <div className="absolute inset-y-0 left-0 w-1 bg-primary" aria-hidden="true" />
      <div className="flex flex-col gap-5 p-5 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-lg font-semibold">{active ? "我的活动安排" : "参与本场活动"}</h2>
              {active ? (
                <Badge className={signupStatusColors[signup.status]}>{signupDisplayStatus(signup)}</Badge>
              ) : null}
            </div>
            <p className="mt-1 text-sm text-muted-foreground">
              {activity.canChangeMySignup
                ? "报名截止前可调整报名意图；团长确认后如需调整，请联系负责人。"
                : "报名已关闭；如需调整已确认名单，请联系活动负责人。"}
            </p>
          </div>
          {active ? (
            <Badge variant="outline">
              {signup.signupIntent === "SIGNUP"
                ? "正常报名"
                : signup.signupIntent === "SUBSTITUTE"
                  ? "主动替补"
                  : "请假申请"}
            </Badge>
          ) : null}
        </div>

        {active ? (
          <div className="flex flex-wrap items-center gap-4 rounded-lg bg-muted/45 p-4">
            {signup.character ? (
              <>
                <GameIcon src={signup.character.classIconUrl} className="size-11 rounded-md" />
                <div className="min-w-0 flex-1">
                  <p className="truncate font-semibold">
                    {signup.character.name} · {signup.character.realm}
                  </p>
                  <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted-foreground">
                    <span className="flex items-center gap-1.5">
                      {spec ? <GameIcon src={spec.iconUrl} className="size-5 rounded" /> : null}
                      <ClassAccent color={signup.character.classColor}>{spec?.name ?? "未指定专精"}</ClassAccent>
                    </span>
                    {signup.preferredRole ? (
                      <span className="flex items-center gap-1.5">
                        <RoleIcon role={signup.preferredRole} />
                        {roleLabels[signup.preferredRole]}
                      </span>
                    ) : null}
                  </div>
                </div>
              </>
            ) : (
              <div className="min-w-0 flex-1">
                <p className="font-medium">请假原因</p>
                <p className="mt-1 whitespace-pre-wrap text-sm text-muted-foreground">{signup.leaveReason}</p>
              </div>
            )}
          </div>
        ) : null}

        {activity.canSignup || activity.canChangeMySignup ? (
          <div className="flex flex-wrap gap-2">
            <Button
              variant={signup?.signupIntent === "SIGNUP" ? "default" : "outline"}
              onClick={() => setDialogIntent("SIGNUP")}
            >
              <UserRoundPlus data-icon="inline-start" />
              {active && signup.signupIntent === "SIGNUP" ? "编辑报名信息" : active ? "改为正常报名" : "我要报名"}
            </Button>
            <Button
              variant={signup?.signupIntent === "SUBSTITUTE" ? "secondary" : "outline"}
              onClick={() => setDialogIntent("SUBSTITUTE")}
            >
              <UsersRound data-icon="inline-start" />
              {active && signup.signupIntent === "SUBSTITUTE" ? "编辑替补信息" : active ? "改为替补" : "报名替补"}
            </Button>
            <Button
              variant={signup?.signupIntent === "LEAVE" ? "secondary" : "outline"}
              onClick={() => setDialogIntent("LEAVE")}
            >
              <X data-icon="inline-start" />
              {active && signup.signupIntent === "LEAVE" ? "编辑请假信息" : active ? "改为请假" : "请假"}
            </Button>
          </div>
        ) : signup?.status === "CONFIRMED" ? (
          <Badge variant="outline" className="w-fit">
            已确认出战 · 如需调整请联系负责人
          </Badge>
        ) : null}
      </div>
      {dialogIntent ? (
        <SignupDialog
          key={dialogIntent}
          activity={activity}
          intent={dialogIntent}
          open
          onOpenChange={(open) => {
            if (!open) setDialogIntent(null);
          }}
          onChanged={onChanged}
        />
      ) : null}
    </section>
  );
}

function SignupDialog({
  activity,
  intent,
  open,
  onOpenChange,
  onChanged,
}: {
  activity: ActivityDetail;
  intent: SignupIntent;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onChanged: () => Promise<void>;
}) {
  const [selectedCharacterId, setSelectedCharacterId] = useState(activity.mySignup?.character?.id ?? "");
  const [preferredSpecId, setPreferredSpecId] = useState<string>(
    activity.mySignup?.preferredSpecId ? String(activity.mySignup.preferredSpecId) : "",
  );
  const [error, setError] = useState<string>();
  const characters = useQuery({
    queryKey: ["characters"],
    queryFn: () => apiRequest("/characters", characterListSchema),
    enabled: open && intent !== "LEAVE",
  });
  const mutation = useMutation({
    mutationFn: (body: z.infer<typeof signupSchema>) =>
      apiRequest(`/activities/${activity.id}/signups`, activityIdResultSchema, {
        method: "POST",
        body: JSON.stringify(body),
      }),
    onSuccess: async () => {
      onOpenChange(false);
      await onChanged();
    },
    onError: (reason) => setError(reason.message),
  });
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const isLeave = intent === "LEAVE";
    const characterId = isLeave ? null : String(data.get("characterId") ?? "");
    const character = characterId ? characters.data?.find((item) => item.id === characterId) : undefined;
    const parsed = signupSchema.safeParse(
      isLeave
        ? { intent, leaveReason: data.get("leaveReason"), note: null }
        : {
            intent,
            characterId,
            preferredSpecId: preferredSpecId ? Number(preferredSpecId) : null,
            note: data.get("note") || null,
          },
    );
    if (!parsed.success) return setError(parsed.error.issues[0]?.message ?? "请检查报名信息");
    if (!isLeave && !character?.availableSpecs.some((spec) => spec.id === parsed.data.preferredSpecId)) {
      return setError("所选专精不属于当前出战角色职业");
    }
    setError(undefined);
    mutation.mutate(parsed.data);
  }
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[85dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{intent === "SIGNUP" ? "正常报名" : intent === "SUBSTITUTE" ? "报名替补" : "请假"}</DialogTitle>
          <DialogDescription>
            {intent === "LEAVE"
              ? "请填写请假原因，负责人无需处理请假申请。"
              : intent === "SUBSTITUTE"
                ? "替补并不代表无需参加；如人数不足，负责人确认后仍需准时参加。"
                : "选择本次出战角色和专精。报名截止前可以修改意图。"}
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={submit}>
          <FieldGroup>
            {intent === "LEAVE" ? (
              <Field>
                <FieldLabel htmlFor="leaveReason">请假原因</FieldLabel>
                <Textarea
                  id="leaveReason"
                  name="leaveReason"
                  maxLength={255}
                  required
                  defaultValue={
                    activity.mySignup?.signupIntent === "LEAVE" ? (activity.mySignup.leaveReason ?? "") : ""
                  }
                  placeholder="请简要说明无法参加本次活动的原因"
                />
              </Field>
            ) : (
              <>
                <Field>
                  <FieldLabel htmlFor="characterId">出战角色</FieldLabel>
                  <Select
                    name="characterId"
                    required
                    value={selectedCharacterId}
                    onValueChange={(value) => {
                      setSelectedCharacterId(value);
                      setPreferredSpecId("");
                    }}
                  >
                    <SelectTrigger id="characterId">
                      <SelectValue placeholder={characters.isPending ? "正在加载角色…" : "请选择角色"} />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectGroup>
                        {characters.data
                          ?.filter((character) => !character.isRetired)
                          .map((character) => (
                            <SelectItem key={character.id} value={character.id}>
                              <GameIcon
                                src={character.classIconUrl}
                                alt=""
                                className="mr-1 inline-block size-4 rounded align-[-3px]"
                              />
                              {character.name} · {character.realm} ·{" "}
                              <ClassAccent color={character.classColor}>{character.className}</ClassAccent>
                              {character.verificationStatus !== "VERIFIED" ? "（未验证）" : ""}
                              {character.isMain ? "（主角色）" : ""}
                            </SelectItem>
                          ))}
                      </SelectGroup>
                    </SelectContent>
                  </Select>
                  <FieldDescription>角色需先通过 WCL 认领或 WCL 搜索后提交审核。</FieldDescription>
                </Field>
                <Field data-disabled={!selectedCharacterId}>
                  <FieldLabel htmlFor="preferredSpecId">本次出战专精</FieldLabel>
                  <Select
                    name="preferredSpecId"
                    value={preferredSpecId}
                    onValueChange={setPreferredSpecId}
                    isDisabled={!selectedCharacterId}
                    required
                  >
                    <SelectTrigger id="preferredSpecId" aria-disabled={!selectedCharacterId}>
                      <SelectValue placeholder={selectedCharacterId ? "请选择本次专精" : "请先选择出战角色"} />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectGroup>
                        {characters.data
                          ?.find((character) => character.id === selectedCharacterId)
                          ?.availableSpecs.map((spec) => (
                            <SelectItem key={spec.id} value={String(spec.id)}>
                              <GameIcon src={spec.iconUrl} className="mr-1 inline-block size-4 rounded align-[-3px]" />
                              {spec.name}
                            </SelectItem>
                          ))}
                      </SelectGroup>
                    </SelectContent>
                  </Select>
                  <FieldDescription>请先选择出战角色，再选择该职业本次使用的专精。</FieldDescription>
                </Field>
                {intent === "SUBSTITUTE" ? (
                  <Alert>
                    <CircleAlert />
                    <AlertTitle>替补也需要准时参加</AlertTitle>
                    <AlertDescription>
                      替补只是人数充足时不优先出战；如报名人数不足，负责人确认后仍需准时参加。当天无法参加请改为请假。
                    </AlertDescription>
                  </Alert>
                ) : null}
                <Field>
                  <FieldLabel htmlFor="note">报名备注</FieldLabel>
                  <Textarea id="note" name="note" maxLength={255} defaultValue={activity.mySignup?.note ?? ""} />
                </Field>
              </>
            )}
            {characters.isError && intent !== "LEAVE" ? (
              <Alert variant="destructive">
                <AlertTitle>角色加载失败</AlertTitle>
                <AlertDescription>{characters.error.message}</AlertDescription>
              </Alert>
            ) : null}
            {error ? (
              <Alert variant="destructive">
                <AlertTitle>报名信息提交失败</AlertTitle>
                <AlertDescription>{error}</AlertDescription>
              </Alert>
            ) : null}
          </FieldGroup>
          <DialogFooter className="mt-4">
            <Button
              type="submit"
              disabled={
                mutation.isPending ||
                (intent !== "LEAVE" && (!characters.data?.length || !selectedCharacterId || !preferredSpecId))
              }
            >
              {mutation.isPending ? <Spinner data-icon="inline-start" /> : <Check data-icon="inline-start" />}
              {intent === "LEAVE" ? "提交请假" : "提交报名意图"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function SignupRoster({
  activity,
  onChanged,
  finalRosterOnly,
  onFinalRosterOnlyChange,
  isViewStateHydrated,
}: {
  activity: ActivityDetail;
  onChanged: () => Promise<void>;
  finalRosterOnly: boolean;
  onFinalRosterOnlyChange: (value: boolean) => void;
  isViewStateHydrated: boolean;
}) {
  const [statusFilter, setStatusFilter] = useState<SignupStatus | "NOT_SIGNED_UP" | "ALL">("ALL");
  const [classFilter, setClassFilter] = useState<number | "ALL">("ALL");
  const [roleFilter, setRoleFilter] = useState<Role | "ALL">("ALL");
  const signupsByUserId = new Map(activity.signups.map((signup) => [signup.userId, signup] as const));
  const targetMemberIds = new Set(activity.signupTargetMembers.map((member) => member.id));
  const allRows: SignupTableRow[] = [
    ...activity.signupTargetMembers.map((member) => {
      const signup = signupsByUserId.get(member.id);
      return signup && signup.status !== "CANCELLED"
        ? toSignupTableRow(signup)
        : {
            key: `expected-${member.id}`,
            signup: null,
            userId: member.id,
            member,
            memberName: member.name,
            character: null,
            preferredRole: null,
            preferredSpecId: null,
            groupNo: null,
            note: null,
            status: "NOT_SIGNED_UP" as const,
            signedUpAt: "",
          };
    }),
    ...activity.signups
      .filter((signup) => signup.status !== "CANCELLED" && !targetMemberIds.has(signup.userId))
      .map(toSignupTableRow),
  ].sort((left, right) => {
    const order = {
      PENDING: 0,
      NOT_SIGNED_UP: 1,
      CONFIRMED: 2,
      BENCH: 3,
      REJECTED: 4,
      LEAVE: 5,
      CANCELLED: 6,
    } as const;
    return order[left.status] - order[right.status] || left.signedUpAt.localeCompare(right.signedUpAt);
  });
  const classOptions = Array.from(
    new Map(
      allRows.flatMap((signup) =>
        signup.character
          ? [
              [
                signup.character.classId,
                {
                  id: signup.character.classId,
                  name: signup.character.className,
                  color: signup.character.classColor,
                  iconUrl: signup.character.classIconUrl,
                },
              ] as const,
            ]
          : [],
      ),
    ).values(),
  ).sort((left, right) => left.name.localeCompare(right.name, "zh-CN"));
  const filteredRows = allRows.filter((signup) => {
    if (statusFilter !== "ALL" && signup.status !== statusFilter) return false;
    if (roleFilter !== "ALL" && signup.preferredRole !== roleFilter) return false;
    if (classFilter !== "ALL" && signup.character?.classId !== classFilter) return false;
    return true;
  });
  const rosterRows = activity.signups.filter((signup) => signup.status === "CONFIRMED" || signup.status === "BENCH");
  const signupRateStats = activity.raid?.progressPlanId
    ? (() => {
        const expectedCount = activity.signupTargetMembers.length;
        const signedUpCount = activity.signups.filter(
          (signup) =>
            targetMemberIds.has(signup.userId) &&
            ["PENDING", "CONFIRMED", "BENCH"].includes(signup.status) &&
            signup.signupIntent !== "LEAVE",
        ).length;
        return {
          expectedCount,
          signedUpCount,
          rate: expectedCount ? signedUpCount / expectedCount : null,
        };
      })()
    : null;
  const canManageRoster =
    activity.canManage &&
    !activity.rosterLockedAt &&
    activity.status !== "FINISHED" &&
    activity.status !== "CANCELLED" &&
    activity.lifecycleStatus !== "COMPLETED" &&
    activity.lifecycleStatus !== "CANCELLED";
  const activityEnded = activity.lifecycleStatus === "COMPLETED" || activity.status === "FINISHED";
  const roleCounts = filteredRows.reduce<Record<Role, number>>(
    (counts, signup) => {
      if (signup.preferredRole && signup.status !== "LEAVE") counts[signup.preferredRole] += 1;
      return counts;
    },
    { TANK: 0, HEALER: 0, MELEE: 0, RANGED: 0 },
  );
  const signupColumns: ColumnDef<SignupTableRow>[] = [
    {
      id: "member",
      accessorFn: (signup) => signup.member.name,
      header: "报名成员",
      cell: ({ row }) => <UserIdentity user={row.original.member} />,
    },
    {
      id: "character",
      accessorFn: (signup) => signup.character?.name ?? signup.memberName,
      header: "报名角色",
      cell: ({ row }) =>
        row.original.character ? (
          <span className="flex flex-wrap items-center gap-2">
            <CharacterIdentity character={row.original.character} />
          </span>
        ) : row.original.status === "LEAVE" ? (
          <Badge variant="outline">请假</Badge>
        ) : (
          "—"
        ),
    },
    {
      id: "spec",
      accessorFn: (signup) =>
        signup.character?.availableSpecs.find((entry) => entry.id === signup.preferredSpecId)?.name ?? "",
      header: "出战专精",
      cell: ({ row }) => {
        const spec = row.original.character?.availableSpecs.find((entry) => entry.id === row.original.preferredSpecId);
        return spec ? (
          <span className="flex items-center gap-2">
            <GameIcon src={spec.iconUrl} alt="" className="size-6 rounded" />
            {spec.name}
          </span>
        ) : (
          "未指定"
        );
      },
    },
    {
      id: "role",
      accessorFn: (signup) => (signup.preferredRole ? roleLabels[signup.preferredRole] : ""),
      header: "职责",
      cell: ({ row }) =>
        row.original.preferredRole ? (
          <span className="flex items-center gap-2">
            <RoleIcon role={row.original.preferredRole} />
            {roleLabels[row.original.preferredRole]}
          </span>
        ) : (
          "未指定"
        ),
    },
    {
      accessorKey: "status",
      header: "状态",
      cell: ({ row }) => (
        <Badge
          className={
            row.original.status === "NOT_SIGNED_UP"
              ? activityEnded
                ? absentColor
                : notSignedUpColor
              : signupStatusColors[row.original.status]
          }
        >
          {row.original.signup ? signupDisplayStatus(row.original.signup) : activityEnded ? "无故缺席" : "未报名"}
        </Badge>
      ),
    },
    {
      accessorKey: "groupNo",
      header: "分组",
      cell: ({ row }) => (row.original.groupNo ? `${row.original.groupNo} 组` : "—"),
    },
    {
      id: "note",
      accessorFn: (signup) => signup.note ?? "",
      header: "备注",
      enableSorting: false,
      cell: ({ row }) =>
        row.original.note ? (
          <HoverCard>
            <HoverCardTrigger asChild>
              <button type="button" className="block max-w-56 truncate text-left underline decoration-dotted">
                {row.original.note}
              </button>
            </HoverCardTrigger>
            <HoverCardContent className="max-w-sm whitespace-pre-wrap">{row.original.note}</HoverCardContent>
          </HoverCard>
        ) : (
          "—"
        ),
    },
  ];
  signupColumns.push({
    id: "actions",
    header: canManageRoster ? "记录 / 处理" : "历史",
    enableSorting: false,
    enableGlobalFilter: false,
    cell: ({ row }) =>
      row.original.signup ? (
        <SignupActions
          activityId={activity.id}
          signup={row.original.signup}
          canManage={canManageRoster}
          onChanged={onChanged}
        />
      ) : (
        "—"
      ),
  });
  if (!isViewStateHydrated) {
    return (
      <Card className="ring-0">
        <CardContent>
          <Skeleton className="h-48 w-full" />
        </CardContent>
      </Card>
    );
  }
  return (
    <Card className="ring-0">
      <CardHeader>
        <CardTitle>{finalRosterOnly ? "最终名单" : "报名列表"}</CardTitle>
        <CardDescription>
          {finalRosterOnly
            ? "仅展示已确认成员和替补，按职责归类。"
            : "成员意图与团长处理结果分别保留；已关联进度计划的身份组成员会列为应报名成员。"}
        </CardDescription>
        {!finalRosterOnly && signupRateStats ? (
          <CardDescription className="font-medium tabular-nums text-foreground">
            报名率 {signupRateStats.rate === null ? "—" : `${(signupRateStats.rate * 100).toFixed(1)}%`} · 已报名{" "}
            {signupRateStats.signedUpCount}/{signupRateStats.expectedCount} 位应报名成员
          </CardDescription>
        ) : null}
        <CardAction className="flex flex-wrap gap-2">
          <Button
            variant={finalRosterOnly ? "default" : "outline"}
            onClick={() => onFinalRosterOnlyChange(!finalRosterOnly)}
            aria-pressed={finalRosterOnly}
          >
            {finalRosterOnly ? "返回报名列表" : "查看最终名单"}
          </Button>
          {canManageRoster ? (
            !finalRosterOnly ? (
              <BulkConfirmDialog activity={activity} onChanged={onChanged} />
            ) : null
          ) : null}
        </CardAction>
      </CardHeader>
      <CardContent>
        {!finalRosterOnly ? (
          <div className="mb-4 flex flex-wrap items-center gap-2 rounded-lg bg-muted/40 p-3">
            <Badge variant="outline">筛选后 {filteredRows.length} 人</Badge>
            {(["TANK", "HEALER", "MELEE", "RANGED"] as const).map((role) => (
              <Badge key={role} variant="secondary" className="gap-1.5">
                <RoleIcon role={role} />
                {roleLabels[role]} {roleCounts[role]}
              </Badge>
            ))}
          </div>
        ) : null}
        {finalRosterOnly ? (
          <FinalRosterGrid signups={rosterRows} />
        ) : (
          <DataTable
            columns={signupColumns}
            data={filteredRows}
            getRowId={(signup) => signup.key}
            getRowClassName={(row) =>
              row.original.userId === activity.mySignup?.userId
                ? "bg-amber-500/10 hover:bg-amber-500/15 dark:bg-amber-300/10 dark:hover:bg-amber-300/15"
                : undefined
            }
            searchPlaceholder="搜索成员、角色…"
            bordered={false}
            paginationResetKey={`${statusFilter}:${classFilter}:${roleFilter}`}
            toolbarContent={
              <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
                <Select
                  value={statusFilter}
                  onValueChange={(value) => setStatusFilter(value as SignupStatus | "NOT_SIGNED_UP" | "ALL")}
                  className="w-auto"
                >
                  <SelectTrigger aria-label="按报名状态筛选" className="w-36 shrink-0 cursor-pointer">
                    <SelectValue placeholder="全部状态" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectGroup>
                      <SelectItem value="ALL">全部状态</SelectItem>
                      <SelectItem value="PENDING" textValue="待确认">
                        <span className="flex items-center gap-2 whitespace-nowrap">
                          <Clock3 className="size-4 shrink-0" />
                          <span>待确认</span>
                        </span>
                      </SelectItem>
                      <SelectItem value="NOT_SIGNED_UP" textValue={activityEnded ? "无故缺席" : "未报名"}>
                        <span className="flex items-center gap-2 whitespace-nowrap">
                          <UserRoundPlus className="size-4 shrink-0" />
                          <span>{activityEnded ? "无故缺席" : "未报名"}</span>
                        </span>
                      </SelectItem>
                      <SelectItem value="CONFIRMED" textValue="已确认">
                        <span className="flex items-center gap-2 whitespace-nowrap">
                          <Check className="size-4 shrink-0" />
                          <span>已确认</span>
                        </span>
                      </SelectItem>
                      <SelectItem value="BENCH" textValue="替补">
                        <span className="flex items-center gap-2 whitespace-nowrap">
                          <UsersRound className="size-4 shrink-0" />
                          <span>替补</span>
                        </span>
                      </SelectItem>
                      <SelectItem value="LEAVE" textValue="请假">
                        <span className="flex items-center gap-2 whitespace-nowrap">
                          <CalendarOff className="size-4 shrink-0" />
                          <span>请假</span>
                        </span>
                      </SelectItem>
                      <SelectItem value="REJECTED" textValue="已拒绝">
                        <span className="flex items-center gap-2 whitespace-nowrap">
                          <X className="size-4 shrink-0" />
                          <span>已拒绝</span>
                        </span>
                      </SelectItem>
                    </SelectGroup>
                  </SelectContent>
                </Select>
                <Select
                  value={classFilter === "ALL" ? "ALL" : String(classFilter)}
                  onValueChange={(value) => setClassFilter(value === "ALL" ? "ALL" : Number(value))}
                  className="w-auto"
                >
                  <SelectTrigger aria-label="按职业筛选" className="w-36 shrink-0 cursor-pointer">
                    <SelectValue placeholder="全部职业" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectGroup>
                      <SelectItem value="ALL">全部职业</SelectItem>
                      {classOptions.map((entry) => (
                        <SelectItem key={entry.id} value={String(entry.id)} textValue={entry.name}>
                          <span className="flex items-center gap-2 whitespace-nowrap">
                            {entry.iconUrl ? (
                              <GameIcon src={entry.iconUrl} className="size-4 shrink-0 rounded-sm" />
                            ) : null}
                            <ClassAccent color={entry.color}>{entry.name}</ClassAccent>
                          </span>
                        </SelectItem>
                      ))}
                    </SelectGroup>
                  </SelectContent>
                </Select>
                <Select
                  value={roleFilter}
                  onValueChange={(value) => setRoleFilter(value as Role | "ALL")}
                  className="w-auto"
                >
                  <SelectTrigger aria-label="按职责筛选" className="w-32 shrink-0 cursor-pointer">
                    <SelectValue placeholder="全部职责" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectGroup>
                      <SelectItem value="ALL">全部职责</SelectItem>
                      {(["TANK", "HEALER", "MELEE", "RANGED"] as const).map((role) => (
                        <SelectItem key={role} value={role} textValue={roleLabels[role]}>
                          <span className="flex items-center gap-2 whitespace-nowrap">
                            <RoleIcon role={role} />
                            <span>{roleLabels[role]}</span>
                          </span>
                        </SelectItem>
                      ))}
                    </SelectGroup>
                  </SelectContent>
                </Select>
              </div>
            }
          />
        )}
      </CardContent>
    </Card>
  );
}

function BulkConfirmDialog({ activity, onChanged }: { activity: ActivityDetail; onChanged: () => Promise<void> }) {
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string>();
  const pending = activity.signups.filter((signup) => signup.status === "PENDING");
  const mutation = useMutation({
    mutationFn: () =>
      apiRequest(`/activities/${activity.id}/signups/confirm-pending`, activityBulkConfirmResultSchema, {
        method: "POST",
      }),
    onSuccess: async () => {
      setOpen(false);
      await onChanged();
    },
    onError: (reason) => setError(reason.message),
  });
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline" disabled={pending.length === 0}>
          一键确认
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>一键确认待确认报名</DialogTitle>
          <DialogDescription>将确认以下 {pending.length} 人。替补和已拒绝报名不会被一键确认。</DialogDescription>
        </DialogHeader>
        <div className="max-h-64 overflow-y-auto rounded-md border">
          {pending.map((signup) => (
            <div key={signup.id} className="border-b px-3 py-2 last:border-b-0">
              <p className="truncate font-medium">{signup.memberName}</p>
              <p className="truncate text-xs text-muted-foreground">
                {signup.character ? `${signup.character.name} · ${signup.character.realm}` : signup.leaveReason}
              </p>
            </div>
          ))}
        </div>
        {error ? (
          <Alert variant="destructive">
            <AlertTitle>批量确认失败</AlertTitle>
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        ) : null}
        <DialogFooter>
          <Button variant="outline" onClick={() => setOpen(false)}>
            返回
          </Button>
          <Button disabled={!pending.length || mutation.isPending} onClick={() => mutation.mutate()}>
            {mutation.isPending ? <Spinner data-icon="inline-start" /> : <Check data-icon="inline-start" />}
            确认 {pending.length} 人
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function ActionConfirmButton({
  label,
  icon,
  destructive,
  confirmDescription,
  pending,
  onClick,
}: {
  label: string;
  icon?: "send";
  destructive?: boolean;
  confirmDescription: string;
  pending: boolean;
  onClick: () => void;
}) {
  return (
    <AlertDialog>
      <AlertDialogTrigger asChild>
        <Button size="sm" variant={destructive ? "destructive" : "default"} disabled={pending}>
          {pending ? (
            <Spinner data-icon="inline-start" />
          ) : icon === "send" ? (
            <Send data-icon="inline-start" />
          ) : destructive ? (
            <X data-icon="inline-start" />
          ) : (
            <CalendarClock data-icon="inline-start" />
          )}
          {label}
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>确认{label}？</AlertDialogTitle>
          <AlertDialogDescription>{confirmDescription}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>返回</AlertDialogCancel>
          <AlertDialogAction variant={destructive ? "destructive" : "default"} onClick={onClick}>
            确认{label}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
function Info({ label, value, icon }: { label: string; value: string; icon?: string | null }) {
  return (
    <div className="p-3">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="mt-1 flex items-center gap-2 font-medium">
        {icon ? <GameIcon src={icon} alt="" className="size-7 rounded object-contain" /> : null}
        {value}
      </p>
    </div>
  );
}
function formatDate(value: string) {
  return formatTtzDateTime(value, "yyyy年M月d日 EEEE HH:mm");
}
function optionalNumber(value: FormDataEntryValue | null) {
  return value === null || value === "" ? null : Number(value);
}
function localDateTimeToIso(value: string) {
  return ttzDateTimeInputToIso(value) ?? value;
}
function toLocal(value: string) {
  return isoToTtzDateTimeInput(value);
}
