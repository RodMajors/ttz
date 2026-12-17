"use client";

import dpsMeleeRoleIcon from "@media/roles/dps-melee.png";
import dpsRangedRoleIcon from "@media/roles/dps-ranged.png";
import healerRoleIcon from "@media/roles/healer.png";
import tankRoleIcon from "@media/roles/tank.png";
import { useMutation } from "@tanstack/react-query";
import {
  type ActivityDetail,
  activityTacticExecutionSaveSchema,
  activityTacticExecutionSchema,
  type activityTacticTargetListSchema,
  type Role,
} from "@ttz/contracts";
import { GripVertical, Pencil, Plus, Replace, Save, Trash2, UserRoundPlus } from "lucide-react";
import { type Dispatch, type ReactNode, type SetStateAction, useEffect, useState } from "react";
import { toast } from "sonner";
import type { z } from "zod";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/app-dialog";
import { ClassAccent } from "@/components/class-accent";
import { GameIcon } from "@/components/game-icon";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { UserIdentity } from "@/components/user-identity";
import { apiRequest } from "@/lib/api-client";
import { FinalRosterCharacterCard, type SignupWithCharacter } from "./final-roster-grid";
import { type ConfirmedSignup, StrategyMemberPickerDialog } from "./strategy-member-picker-dialog";

type WorkspaceItem = z.infer<typeof activityTacticTargetListSchema>[number]["items"][number];
type EntryDraft = {
  key: string;
  signupId: string;
  orderIndex: number;
  offsetMs: number;
  windowMs: number | null;
  phaseLabel: string | null;
  occurrence: number;
  reminderMs: number | null;
};

const roleLabels: Record<Role, string> = { TANK: "坦克", HEALER: "治疗", MELEE: "近战输出", RANGED: "远程输出" };
const roleIcons: Record<Role, string> = {
  TANK: tankRoleIcon.src,
  HEALER: healerRoleIcon.src,
  MELEE: dpsMeleeRoleIcon.src,
  RANGED: dpsRangedRoleIcon.src,
};

/** 活动内战术任务的人员安排编辑器。 */
export function ActivityTaskExecutionEditor({
  canEdit,
  activity,
  targetId,
  item,
  onSaved,
}: {
  canEdit: boolean;
  activity: ActivityDetail;
  targetId: string;
  item: WorkspaceItem;
  onSaved: () => Promise<void>;
}) {
  const signups = activity.signups.filter(
    (signup): signup is SignupWithCharacter => signup.status === "CONFIRMED" && signup.character !== null,
  );
  const [notes, setNotes] = useState(item.execution?.notes ?? "");
  const [entries, setEntries] = useState<EntryDraft[]>(() =>
    (item.execution?.entries ?? []).map((entry) => ({
      key: entry.id,
      signupId: entry.signupId,
      orderIndex: entry.orderIndex,
      offsetMs: entry.offsetMs,
      windowMs: entry.windowMs ?? null,
      phaseLabel: entry.phaseLabel ?? null,
      occurrence: entry.occurrence,
      reminderMs: entry.reminderMs ?? null,
    })),
  );
  const [error, setError] = useState<string>();
  const save = useMutation({
    mutationFn: async () => {
      const input = activityTacticExecutionSaveSchema.parse({
        revision: item.execution?.revision ?? 0,
        notes: notes.trim() || null,
        entries: entries.map(({ key: _key, ...entry }, orderIndex) => ({
          ...entry,
          orderIndex,
          windowMs: entry.windowMs || null,
          phaseLabel: entry.phaseLabel || null,
          reminderMs: entry.reminderMs || null,
        })),
      });
      return apiRequest(
        `/tactics/activities/${activity.id}/targets/${targetId}/items/${item.id}/execution`,
        activityTacticExecutionSchema,
        { method: "PUT", body: JSON.stringify(input) },
      );
    },
    onSuccess: async () => {
      setError(undefined);
      toast.success("本场任务安排已保存");
      await onSaved();
    },
    onError: (reason) => {
      setError(reason.message);
      toast.error("本场任务安排保存失败", { description: reason.message });
    },
  });

  return (
    <Card className="mx-auto w-full max-w-5xl">
      <CardHeader>
        <CardTitle className="flex flex-wrap items-center gap-2">
          {item.label}
          <Badge variant="secondary">{taskKindLabel(item.kind)}</Badge>
        </CardTitle>
        <CardDescription>
          {item.description || item.encounterSection?.title || "为本场活动安排已确认成员。"}
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {item.kind === "ASSIGNMENT" ? (
          <AssignmentEntries canEdit={canEdit} signups={signups} entries={entries} setEntries={setEntries} />
        ) : item.kind === "SEQUENCE" ? (
          <SequenceEntries canEdit={canEdit} signups={signups} entries={entries} setEntries={setEntries} />
        ) : (
          <TimelineEntries canEdit={canEdit} signups={signups} entries={entries} setEntries={setEntries} />
        )}
        <div className="flex flex-col gap-2">
          <FieldLabel htmlFor={`execution-notes-${item.id}`}>本场执行备注（可选）</FieldLabel>
          <Textarea
            id={`execution-notes-${item.id}`}
            value={notes}
            maxLength={20_000}
            disabled={!canEdit}
            onChange={(event) => setNotes(event.target.value)}
          />
        </div>
        {error ? (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        ) : null}
        {canEdit ? (
          <div className="flex justify-end">
            <Button type="button" disabled={save.isPending} onClick={() => save.mutate()}>
              <Save data-icon="inline-start" />
              保存本场安排
            </Button>
          </div>
        ) : activity.canManage ? (
          <p className="text-sm text-muted-foreground">活动已锁定、结束或当前用户无管理权限，人员安排只读。</p>
        ) : null}
      </CardContent>
    </Card>
  );
}

function AssignmentEntries({ canEdit, signups, entries, setEntries }: EntryEditorProps) {
  const [pickerOpen, setPickerOpen] = useState(false);
  return (
    <section className="flex flex-col gap-3">
      <EntrySectionHeader
        title="普通分配"
        canEdit={canEdit}
        hasSignups={signups.length > 0}
        onAdd={() => setPickerOpen(true)}
      />
      {entries.length ? (
        <div className="grid grid-cols-[repeat(auto-fit,minmax(7rem,7rem))] justify-start gap-x-4 gap-y-7 py-2">
          {entries.map((entry) => {
            const signup = signups.find((candidate) => candidate.id === entry.signupId);
            return signup ? (
              <FinalRosterCharacterCard
                key={entry.key}
                signup={signup}
                onRemove={canEdit ? () => removeEntry(setEntries, entry.key) : undefined}
              />
            ) : (
              <div
                key={entry.key}
                className="flex h-28 w-28 items-center justify-center rounded-lg border border-dashed p-2 text-center text-xs text-muted-foreground"
              >
                成员不在当前最终名单
              </div>
            );
          })}
        </div>
      ) : (
        <EmptyEntries text="尚未添加成员。普通分配允许同一成员重复添加。" />
      )}
      {!signups.length ? <p className="text-xs text-muted-foreground">最终名单中暂无可分配成员。</p> : null}
      {canEdit ? (
        <StrategyMemberPickerDialog
          open={pickerOpen}
          onOpenChange={setPickerOpen}
          signups={signups}
          onSelect={(signup) => {
            setEntries((current) => [...current, createEntry(signup.id, current.length)]);
            setPickerOpen(false);
          }}
        />
      ) : null}
    </section>
  );
}

type PickerAction = { kind: "append" } | { kind: "insert-after" | "replace"; key: string };

function SequenceEntries({ canEdit, signups, entries, setEntries }: EntryEditorProps) {
  const [pickerAction, setPickerAction] = useState<PickerAction | null>(null);
  const [draggedKey, setDraggedKey] = useState<string | null>(null);
  const choose = (signup: ConfirmedSignup) => {
    const action = pickerAction;
    if (!action) return;
    setEntries((current) => {
      if (action.kind === "append") return normalize([...current, createEntry(signup.id, current.length)]);
      const index = current.findIndex((entry) => entry.key === action.key);
      if (index < 0) return current;
      if (action.kind === "replace")
        return current.map((entry) => (entry.key === action.key ? { ...entry, signupId: signup.id } : entry));
      const next = [...current];
      next.splice(index + 1, 0, createEntry(signup.id, index + 1));
      return normalize(next);
    });
    setPickerAction(null);
  };
  const dropOn = (targetKey: string) => {
    if (!draggedKey || draggedKey === targetKey) return;
    setEntries((current) => {
      const from = current.findIndex((entry) => entry.key === draggedKey);
      const to = current.findIndex((entry) => entry.key === targetKey);
      if (from < 0 || to < 0) return current;
      const next = [...current];
      const [entry] = next.splice(from, 1);
      if (entry) next.splice(from < to ? to - 1 : to, 0, entry);
      return normalize(next);
    });
    setDraggedKey(null);
  };
  return (
    <section className="flex flex-col gap-3">
      <EntrySectionHeader
        title="顺序分配"
        canEdit={canEdit}
        hasSignups={signups.length > 0}
        onAdd={() => setPickerAction({ kind: "append" })}
        addLabel="添加到末尾"
      />
      <div className="overflow-x-auto rounded-md border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="w-20">顺序</TableHead>
              <TableHead>专精 / 角色</TableHead>
              <TableHead>用户</TableHead>
              <TableHead>职业</TableHead>
              <TableHead>职责</TableHead>
              {canEdit ? <TableHead className="w-28 text-right">操作</TableHead> : null}
            </TableRow>
          </TableHeader>
          <TableBody>
            {entries.map((entry, index) => (
              <TableRow
                key={entry.key}
                draggable={canEdit}
                className={draggedKey === entry.key ? "opacity-45" : undefined}
                onDragStart={(event) => {
                  setDraggedKey(entry.key);
                  event.dataTransfer.effectAllowed = "move";
                  event.dataTransfer.setData("text/plain", entry.key);
                }}
                onDragOver={(event) => event.preventDefault()}
                onDrop={(event) => {
                  event.preventDefault();
                  dropOn(entry.key);
                }}
                onDragEnd={() => setDraggedKey(null)}
              >
                <TableCell className="font-mono">
                  <span className="inline-flex items-center gap-1.5">
                    {canEdit ? <GripVertical className="size-4 cursor-grab text-muted-foreground" /> : null}
                    {index + 1}
                  </span>
                </TableCell>
                <MemberCells signup={signups.find((signup) => signup.id === entry.signupId)} />
                {canEdit ? (
                  <TableCell>
                    <div className="flex justify-end gap-1">
                      <IconAction
                        label={`替换第${index + 1}项成员`}
                        title="替换成员"
                        disabled={!canEdit || !signups.length}
                        onClick={() => setPickerAction({ kind: "replace", key: entry.key })}
                      >
                        <Replace />
                      </IconAction>
                      <IconAction
                        label={`在第${index + 1}项后添加成员`}
                        title="在此项后添加成员"
                        disabled={!canEdit || !signups.length}
                        onClick={() => setPickerAction({ kind: "insert-after", key: entry.key })}
                      >
                        <UserRoundPlus />
                      </IconAction>
                      <IconAction
                        label={`删除第${index + 1}项`}
                        title="删除此行"
                        disabled={!canEdit}
                        onClick={() => removeEntry(setEntries, entry.key)}
                      >
                        <Trash2 />
                      </IconAction>
                    </div>
                  </TableCell>
                ) : null}
              </TableRow>
            ))}
            {!entries.length ? (
              <TableRow>
                <TableCell colSpan={canEdit ? 6 : 5} className="h-20 text-center text-sm text-muted-foreground">
                  暂无顺序分配成员
                </TableCell>
              </TableRow>
            ) : null}
          </TableBody>
        </Table>
      </div>
      <StrategyMemberPickerDialog
        open={pickerAction !== null}
        onOpenChange={(open) => {
          if (!open) setPickerAction(null);
        }}
        signups={signups}
        onSelect={choose}
      />
    </section>
  );
}

function TimelineEntries({ canEdit, signups, entries, setEntries }: EntryEditorProps) {
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<EntryDraft | null>(null);
  const openAdd = () => {
    setEditing(null);
    setDialogOpen(true);
  };
  const save = (entry: EntryDraft) => {
    setEntries((current) =>
      current.some((row) => row.key === entry.key)
        ? current.map((row) => (row.key === entry.key ? entry : row))
        : normalize([...current, { ...entry, orderIndex: current.length }]),
    );
    setDialogOpen(false);
    setEditing(null);
  };
  return (
    <section className="flex flex-col gap-3">
      <EntrySectionHeader
        title="时序分配"
        canEdit={canEdit}
        hasSignups={signups.length > 0}
        onAdd={openAdd}
        addLabel="添加时序任务"
      />
      <div className="overflow-x-auto rounded-md border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="w-16">序号</TableHead>
              <TableHead>专精 / 角色</TableHead>
              <TableHead>用户</TableHead>
              <TableHead>职业</TableHead>
              <TableHead>职责</TableHead>
              <TableHead>时间 / 阶段</TableHead>
              {canEdit ? <TableHead className="w-20 text-right">操作</TableHead> : null}
            </TableRow>
          </TableHeader>
          <TableBody>
            {entries.map((entry, index) => (
              <TableRow key={entry.key}>
                <TableCell className="font-mono">{index + 1}</TableCell>
                <MemberCells signup={signups.find((signup) => signup.id === entry.signupId)} />
                <TableCell className="min-w-40 text-xs leading-5">
                  <div>
                    +{(entry.offsetMs / 1000).toFixed(1)} 秒
                    {entry.windowMs !== null ? ` · 窗口 ${(entry.windowMs / 1000).toFixed(1)} 秒` : ""}
                  </div>
                  <div className="text-muted-foreground">
                    {entry.phaseLabel || "未标记阶段"} · 序号 {entry.occurrence}
                    {entry.reminderMs !== null ? ` · 提前 ${(entry.reminderMs / 1000).toFixed(1)} 秒提醒` : ""}
                  </div>
                </TableCell>
                {canEdit ? (
                  <TableCell>
                    <div className="flex justify-end gap-1">
                      <IconAction
                        label={`编辑第${index + 1}个时序任务`}
                        title="编辑时序任务"
                        disabled={!canEdit || !signups.length}
                        onClick={() => {
                          setEditing(entry);
                          setDialogOpen(true);
                        }}
                      >
                        <Pencil />
                      </IconAction>
                      <IconAction
                        label={`删除第${index + 1}个时序任务`}
                        title="删除时序任务"
                        disabled={!canEdit}
                        onClick={() => removeEntry(setEntries, entry.key)}
                      >
                        <Trash2 />
                      </IconAction>
                    </div>
                  </TableCell>
                ) : null}
              </TableRow>
            ))}
            {!entries.length ? (
              <TableRow>
                <TableCell colSpan={canEdit ? 7 : 6} className="h-20 text-center text-sm text-muted-foreground">
                  暂无时序分配
                </TableCell>
              </TableRow>
            ) : null}
          </TableBody>
        </Table>
      </div>
      {canEdit ? (
        <TimelineEntryDialog
          open={dialogOpen}
          onOpenChange={setDialogOpen}
          initialEntry={editing}
          signups={signups}
          onSubmit={save}
        />
      ) : null}
    </section>
  );
}

function TimelineEntryDialog({
  open,
  onOpenChange,
  initialEntry,
  signups,
  onSubmit,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initialEntry: EntryDraft | null;
  signups: ConfirmedSignup[];
  onSubmit: (entry: EntryDraft) => void;
}) {
  const [signupId, setSignupId] = useState("");
  const [offset, setOffset] = useState<number | "">(0);
  const [windowSeconds, setWindowSeconds] = useState<number | "">("");
  const [occurrence, setOccurrence] = useState<number | "">(0);
  const [reminder, setReminder] = useState<number | "">("");
  const [phase, setPhase] = useState("");
  const [pickerOpen, setPickerOpen] = useState(false);
  useEffect(() => {
    if (!open) return;
    setSignupId(initialEntry?.signupId ?? "");
    setOffset(initialEntry ? initialEntry.offsetMs / 1000 : 0);
    setWindowSeconds(initialEntry?.windowMs == null ? "" : initialEntry.windowMs / 1000);
    setOccurrence(initialEntry?.occurrence ?? 0);
    setReminder(initialEntry?.reminderMs == null ? "" : initialEntry.reminderMs / 1000);
    setPhase(initialEntry?.phaseLabel ?? "");
  }, [initialEntry, open]);
  const selected = signups.find((signup) => signup.id === signupId);
  const submit = () => {
    if (!signupId) return;
    onSubmit({
      key: initialEntry?.key ?? crypto.randomUUID(),
      signupId,
      orderIndex: initialEntry?.orderIndex ?? 0,
      offsetMs: Math.round(Number(offset || 0) * 1000),
      windowMs: windowSeconds === "" ? null : Math.round(windowSeconds * 1000),
      phaseLabel: phase.trim() || null,
      occurrence: Number(occurrence || 0),
      reminderMs: reminder === "" ? null : Math.round(reminder * 1000),
    });
  };
  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>{initialEntry ? "编辑时序任务" : "添加时序任务"}</DialogTitle>
            <DialogDescription>选择执行成员，并设置相对于战斗开始时间的安排参数。</DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-4">
            <div className="flex items-center justify-between gap-3 rounded-md border p-3">
              {selected ? (
                <MemberSummary signup={selected} />
              ) : (
                <span className="text-sm text-muted-foreground">尚未选择成员</span>
              )}
              <Button type="button" variant="outline" disabled={!signups.length} onClick={() => setPickerOpen(true)}>
                <UserRoundPlus data-icon="inline-start" />
                选择成员
              </Button>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <TimingInput id="timeline-offset" label="开战后秒数" value={offset} onChange={setOffset} max={86400} />
              <TimingInput
                id="timeline-window"
                label="时间窗秒数"
                value={windowSeconds}
                onChange={setWindowSeconds}
                max={86400}
              />
              <TimingInput
                id="timeline-occurrence"
                label="施法序号"
                value={occurrence}
                onChange={setOccurrence}
                max={65535}
                step={1}
              />
              <TimingInput
                id="timeline-reminder"
                label="提前提醒秒数"
                value={reminder}
                onChange={setReminder}
                max={86400}
              />
              <div className="flex flex-col gap-1 sm:col-span-2">
                <FieldLabel htmlFor="timeline-phase">阶段（可选）</FieldLabel>
                <Input
                  id="timeline-phase"
                  maxLength={64}
                  value={phase}
                  onChange={(event) => setPhase(event.target.value)}
                  placeholder="例如：P2 / 转阶段"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
                取消
              </Button>
              <Button type="button" disabled={!signupId} onClick={submit}>
                {initialEntry ? "保存修改" : "添加任务"}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
      <StrategyMemberPickerDialog
        open={pickerOpen}
        onOpenChange={setPickerOpen}
        signups={signups}
        onSelect={(signup) => {
          setSignupId(signup.id);
          setPickerOpen(false);
        }}
      />
    </>
  );
}

function MemberSummary({ signup }: { signup: ConfirmedSignup }) {
  const spec = signup.character.availableSpecs.find((entry) => entry.id === signup.preferredSpecId);
  return (
    <div className="flex min-w-0 items-center gap-2">
      <GameIcon src={spec?.iconUrl ?? signup.character.classIconUrl} alt="" className="size-9 shrink-0 rounded" />
      <div className="min-w-0">
        <ClassAccent color={signup.character.classColor}>
          <span className="block truncate text-sm font-medium">{signup.character.name}</span>
        </ClassAccent>
        <span className="block truncate text-xs text-muted-foreground">
          {signup.memberName} · {spec?.name ?? "未指定专精"}
        </span>
      </div>
    </div>
  );
}

function MemberCells({ signup }: { signup?: ConfirmedSignup }) {
  if (!signup)
    return (
      <TableCell colSpan={4} className="text-sm text-muted-foreground">
        成员已不在最终名单，可使用“替换”重新分配。
      </TableCell>
    );
  const character = signup.character;
  const spec = character.availableSpecs.find((entry) => entry.id === signup.preferredSpecId);
  return (
    <>
      <TableCell>
        <div className="flex min-w-40 items-center gap-2">
          <GameIcon src={spec?.iconUrl ?? character.classIconUrl} alt="" className="size-8 shrink-0 rounded" />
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
        <UserIdentity user={signup.member} className="max-w-36" />
      </TableCell>
      <TableCell>
        <div className="flex items-center gap-2 whitespace-nowrap">
          <GameIcon src={character.classIconUrl} alt="" className="size-5 shrink-0 rounded" />
          {character.className}
        </div>
      </TableCell>
      <TableCell>
        {signup.preferredRole ? (
          <div className="flex items-center gap-2 whitespace-nowrap">
            <GameIcon src={roleIcons[signup.preferredRole]} alt="" className="size-5 shrink-0 object-contain" />
            {roleLabels[signup.preferredRole]}
          </div>
        ) : (
          <span className="text-muted-foreground">未指定</span>
        )}
      </TableCell>
    </>
  );
}

function EntrySectionHeader({
  title,
  canEdit,
  hasSignups,
  onAdd,
  addLabel = "添加成员",
}: {
  title: string;
  canEdit: boolean;
  hasSignups: boolean;
  onAdd: () => void;
  addLabel?: string;
}) {
  return (
    <div className="flex items-center justify-between gap-2">
      <h3 className="font-medium">{title}</h3>
      {canEdit ? (
        <Button type="button" size="sm" variant="outline" disabled={!hasSignups} onClick={onAdd}>
          <Plus data-icon="inline-start" />
          {addLabel}
        </Button>
      ) : null}
    </div>
  );
}

function IconAction({
  label,
  title,
  disabled,
  onClick,
  children,
}: {
  label: string;
  title: string;
  disabled?: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button type="button" size="icon-sm" variant="ghost" aria-label={label} disabled={disabled} onClick={onClick}>
          {children}
        </Button>
      </TooltipTrigger>
      <TooltipContent>{title}</TooltipContent>
    </Tooltip>
  );
}

function EntrySectionEmpty({ children }: { children: ReactNode }) {
  return (
    <p className="rounded-md border border-dashed px-4 py-8 text-center text-sm text-muted-foreground">{children}</p>
  );
}

function removeEntry(setEntries: Dispatch<SetStateAction<EntryDraft[]>>, key: string) {
  setEntries((current) => normalize(current.filter((entry) => entry.key !== key)));
}

function normalize(entries: EntryDraft[]) {
  return entries.map((entry, orderIndex) => ({ ...entry, orderIndex }));
}

function createEntry(signupId: string, orderIndex: number): EntryDraft {
  return {
    key: crypto.randomUUID(),
    signupId,
    orderIndex,
    offsetMs: 0,
    windowMs: null,
    phaseLabel: null,
    occurrence: 0,
    reminderMs: null,
  };
}

type EntryEditorProps = {
  canEdit: boolean;
  signups: ConfirmedSignup[];
  entries: EntryDraft[];
  setEntries: Dispatch<SetStateAction<EntryDraft[]>>;
};

function EmptyEntries({ text }: { text: string }) {
  return <EntrySectionEmpty>{text}</EntrySectionEmpty>;
}

function TimingInput({
  id,
  label,
  value,
  onChange,
  max,
  step = 0.1,
}: {
  id: string;
  label: string;
  value: number | "";
  onChange: (value: number | "") => void;
  max: number;
  step?: number;
}) {
  return (
    <div className="flex flex-col gap-1">
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <Input
        id={id}
        type="number"
        min="0"
        max={max}
        step={step}
        value={value}
        onChange={(event) => onChange(event.target.value === "" ? "" : Number(event.target.value))}
      />
    </div>
  );
}

function taskKindLabel(kind: WorkspaceItem["kind"]) {
  return kind === "ASSIGNMENT" ? "普通分配" : kind === "SEQUENCE" ? "顺序任务" : "时序任务";
}
