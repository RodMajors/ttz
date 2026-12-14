"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Underline from "@tiptap/extension-underline";
import { EditorContent, type JSONContent, useEditor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import {
  type ActivityDetail,
  activityBossNoteCommitResultSchema,
  type activityBossNoteCommitSchema,
  activityBossNoteDraftDeleteResultSchema,
  activityBossNoteDraftSaveResultSchema,
  type activityBossNoteDraftSaveSchema,
  activityTacticExecutionSaveSchema,
  activityTacticExecutionSchema,
  activityTacticTargetListSchema,
  tiptapNoteDocumentSchema,
} from "@ttz/contracts";
import {
  AlignLeft,
  ArrowDown,
  ArrowUp,
  Bold,
  Check,
  CircleAlert,
  Code,
  Heading1,
  Heading2,
  Heading3,
  Italic,
  Link2,
  List,
  ListOrdered,
  LoaderCircle,
  Plus,
  Quote,
  Redo2,
  Save,
  Strikethrough,
  Trash2,
  Underline as UnderlineIcon,
  Undo2,
} from "lucide-react";
import { type ReactNode, useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import type { z } from "zod";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/app-select";
import { CharacterIdentity } from "@/components/character-identity";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { UserIdentity } from "@/components/user-identity";
import { apiRequest } from "@/lib/api-client";

type Activity = ActivityDetail;
type Target = NonNullable<NonNullable<Activity["raid"]>["targets"][number]>;
type WorkspaceTarget = z.infer<typeof activityTacticTargetListSchema>[number];
type WorkspaceItem = WorkspaceTarget["items"][number];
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

const starterExtensions = [
  StarterKit.configure({
    heading: { levels: [1, 2, 3] },
    codeBlock: false,
    underline: false,
    link: {
      autolink: false,
      linkOnPaste: false,
      openOnClick: false,
      defaultProtocol: "https",
      protocols: ["https"],
      isAllowedUri: (url, { defaultValidate }) => url.startsWith("https://") && defaultValidate(url),
      shouldAutoLink: () => false,
      HTMLAttributes: { rel: "noopener noreferrer nofollow", target: "_blank" },
    },
  }),
  Underline,
];

/** 使用新策略引用、本场执行和 TipTap 笔记的活动 Boss 工作区。 */
export function ActivityTacticWorkspace({
  activity,
  target,
  onChanged,
}: {
  activity: Activity;
  target: Target;
  onChanged: () => Promise<void>;
}) {
  const queryClient = useQueryClient();
  const canEdit =
    activity.canManage &&
    !activity.rosterLockedAt &&
    activity.lifecycleStatus !== "COMPLETED" &&
    activity.status !== "FINISHED" &&
    activity.status !== "CANCELLED";
  const queryKey = ["tactics", "activity-execution", activity.id];
  const query = useQuery({
    queryKey,
    queryFn: () => apiRequest(`/tactics/activities/${activity.id}/execution`, activityTacticTargetListSchema),
  });
  const workspaceTarget = query.data?.find((entry) => entry.targetId === target.id);
  const visibleItems = useMemo(
    () => (workspaceTarget?.items ?? []).filter((item) => !item.archivedAt || item.execution !== null),
    [workspaceTarget?.items],
  );
  const [selectedItemId, setSelectedItemId] = useState<string>("");
  useEffect(() => {
    if (!visibleItems.length) setSelectedItemId("__boss_note__");
    else if (!visibleItems.some((item) => item.id === selectedItemId)) setSelectedItemId(visibleItems[0]?.id ?? "");
  }, [visibleItems, selectedItemId]);
  const selectedItem = visibleItems.find((item) => item.id === selectedItemId);

  if (query.isPending) {
    return (
      <div className="flex flex-col gap-3">
        <Skeleton className="h-12 w-full" />
        <Skeleton className="h-72 w-full" />
      </div>
    );
  }
  if (query.isError) {
    return (
      <Alert variant="destructive">
        <CircleAlert />
        <AlertTitle>战术执行信息加载失败</AlertTitle>
        <AlertDescription>{query.error.message}</AlertDescription>
      </Alert>
    );
  }
  if (!workspaceTarget) {
    return (
      <Alert variant="destructive">
        <CircleAlert />
        <AlertTitle>找不到活动 Boss 目标</AlertTitle>
        <AlertDescription>请刷新活动页面后重试。</AlertDescription>
      </Alert>
    );
  }

  const tabs = [
    ...visibleItems.map((item) => ({ id: item.id, label: item.label, kind: item.kind })),
    { id: "__boss_note__", label: "本场笔记", kind: "NOTE" as const },
  ];
  return (
    <section className="flex min-w-0 flex-col gap-4" aria-label={`${target.bossName}活动战术`}>
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <p className="text-xs font-medium tracking-[0.16em] text-muted-foreground uppercase">Encounter playbook</p>
          <h2 className="mt-1 text-lg font-semibold tracking-tight">{target.bossName} 战术板</h2>
        </div>
        <Badge variant="secondary">{visibleItems.length} 项 · 独立本场笔记</Badge>
      </div>
      <div className="min-w-0 overflow-x-auto px-0.5 pt-0.5 pb-3">
        <div
          role="tablist"
          aria-label={`${target.bossName}战术项`}
          className="mx-auto flex w-max min-w-full justify-center gap-2"
        >
          {tabs.map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={selectedItemId === tab.id}
              onClick={() => setSelectedItemId(tab.id)}
              className="min-w-36 rounded-md border bg-card px-4 py-2.5 text-sm font-medium shadow-sm transition-colors hover:border-primary/50 aria-selected:border-primary aria-selected:bg-primary/5 aria-selected:text-primary"
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>
      {selectedItemId === "__boss_note__" ? (
        <ActivityBossNoteEditor
          activity={activity}
          canEdit={canEdit}
          targetId={target.id}
          note={workspaceTarget.note}
          onSaved={async () => {
            await queryClient.invalidateQueries({ queryKey });
            await onChanged();
          }}
        />
      ) : selectedItem ? (
        <StrategyItemPanel
          activity={activity}
          canEdit={canEdit && (!selectedItem.archivedAt || selectedItem.execution !== null)}
          targetId={target.id}
          item={selectedItem}
          onSaved={() => queryClient.invalidateQueries({ queryKey })}
        />
      ) : (
        <EmptyNewStrategy />
      )}
      {query.isSuccess && !query.data?.some((entry) => entry.targetId === target.id) ? (
        <p role="alert" className="text-sm text-destructive">
          新版战术数据为空：活动可能尚未迁移到直接预案关联。
        </p>
      ) : null}
    </section>
  );
}

function EmptyNewStrategy() {
  return (
    <Card>
      <CardHeader>
        <CardTitle>此 Boss 未选择预案</CardTitle>
        <CardDescription>活动战术可在活动编辑或创建阶段关联 Boss 预案。</CardDescription>
      </CardHeader>
      <CardContent>
        <p className="text-sm text-muted-foreground">
          本场笔记仍可使用上方“本场笔记”标签；当前活动没有预设任务内容项。
        </p>
      </CardContent>
    </Card>
  );
}

function StrategyItemPanel({
  activity,
  canEdit,
  targetId,
  item,
  onSaved,
}: {
  activity: Activity;
  canEdit: boolean;
  targetId: string;
  item: WorkspaceItem;
  onSaved: () => Promise<void>;
}) {
  if (item.kind === "POSITIONING") return <PositioningPreset item={item} />;
  return (
    <TaskExecutionEditor canEdit={canEdit} activity={activity} targetId={targetId} item={item} onSaved={onSaved} />
  );
}

function PositioningPreset({ item }: { item: WorkspaceItem }) {
  const config = item.config as Record<string, unknown> | null;
  const width = typeof config?.width === "number" ? config.width : 1000;
  const height = typeof config?.height === "number" ? config.height : 700;
  const background = typeof config?.background === "string" ? config.background : "CIRCLE_ARENA";
  const imageUrl =
    typeof config?.imageUrl === "string" && config.imageUrl.startsWith("https://") ? config.imageUrl : null;
  const shapes = Array.isArray(config?.shapes) ? (config.shapes as Record<string, unknown>[]) : [];
  return (
    <Card>
      <CardHeader>
        <CardTitle>{item.label}</CardTitle>
        <CardDescription>{item.description || "Boss 预案中的站位预设（只读）。"}</CardDescription>
      </CardHeader>
      <CardContent>
        {config ? (
          <PositioningSvg width={width} height={height} background={background} imageUrl={imageUrl} shapes={shapes} />
        ) : (
          <p className="text-sm text-muted-foreground">站位预设尚未配置画布。</p>
        )}
      </CardContent>
    </Card>
  );
}

function PositioningSvg({
  width,
  height,
  background,
  imageUrl,
  shapes,
}: {
  width: number;
  height: number;
  background: string;
  imageUrl: string | null;
  shapes: Record<string, unknown>[];
}) {
  return (
    <div className="overflow-auto rounded-lg border bg-black p-2">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        role="img"
        aria-label="站位预设画布"
        className="mx-auto max-h-[70vh] w-full min-w-[480px]"
      >
        <rect width={width} height={height} fill={background === "PLAIN" ? "#050505" : "#111827"} />
        {background === "CUSTOM_IMAGE" && imageUrl ? (
          <image href={imageUrl} width={width} height={height} preserveAspectRatio="none" />
        ) : null}
        {background === "CIRCLE_ARENA" ? (
          <circle
            cx={width / 2}
            cy={height / 2}
            r={Math.min(width, height) * 0.38}
            fill="#263238"
            stroke="#cbd5e1"
            strokeWidth="5"
          />
        ) : null}
        {background === "SQUARE_ARENA" ? (
          <rect
            x={width * 0.11}
            y={height * 0.12}
            width={width * 0.78}
            height={height * 0.76}
            fill="#263238"
            stroke="#cbd5e1"
            strokeWidth="5"
          />
        ) : null}
        {background === "HEX_ARENA" ? (
          <polygon
            points={`${width * 0.26},${height * 0.13} ${width * 0.74},${height * 0.13} ${width * 0.9},${height * 0.5} ${width * 0.74},${height * 0.87} ${width * 0.26},${height * 0.87} ${width * 0.1},${height * 0.5}`}
            fill="#263238"
            stroke="#cbd5e1"
            strokeWidth="5"
          />
        ) : null}
        {shapes.map((shape, index) => {
          const id = typeof shape.id === "string" ? shape.id : String(index);
          const color = typeof shape.color === "string" ? shape.color : "yellow";
          const x = typeof shape.x === "number" ? shape.x : 0;
          const y = typeof shape.y === "number" ? shape.y : 0;
          if (shape.type === "circle")
            return (
              <circle
                key={id}
                cx={x}
                cy={y}
                r={Number(shape.radius) || 30}
                fill={shape.fill ? color : "none"}
                stroke={color}
                strokeWidth="5"
              />
            );
          if (shape.type === "rect")
            return (
              <rect
                key={id}
                x={x}
                y={y}
                width={Number(shape.width) || 100}
                height={Number(shape.height) || 80}
                fill={shape.fill ? color : "none"}
                stroke={color}
                strokeWidth="5"
              />
            );
          if (shape.type === "text")
            return (
              <text key={id} x={x} y={y} fill={color} fontSize={Number(shape.fontSize) || 22}>
                {String(shape.text ?? "")}
              </text>
            );
          if (shape.type === "slot")
            return (
              <g key={id}>
                <circle cx={x} cy={y} r="24" fill={color} stroke="white" strokeWidth="3" />
                <text x={x} y={y + 5} textAnchor="middle" fontSize="12" fill="black">
                  站位
                </text>
              </g>
            );
          if ((shape.type === "line" || shape.type === "arrow") && Array.isArray(shape.points)) {
            const points = shape.points.filter((point): point is number => typeof point === "number");
            const pointString = points
              .reduce<string[]>((result, point, pointIndex) => {
                if (pointIndex % 2 === 0) result.push(`${point},${points[pointIndex + 1] ?? 0}`);
                return result;
              }, [])
              .join(" ");
            return (
              <g key={id}>
                {shape.type === "arrow" ? (
                  <defs>
                    <marker id={`arrow-${id}`} markerWidth="10" markerHeight="10" refX="8" refY="3" orient="auto">
                      <path d="M0,0 L0,6 L9,3 z" fill={color} />
                    </marker>
                  </defs>
                ) : null}
                <polyline
                  points={pointString}
                  fill="none"
                  stroke={color}
                  strokeWidth={Number(shape.strokeWidth) || 4}
                  markerEnd={shape.type === "arrow" ? `url(#arrow-${id})` : undefined}
                />
              </g>
            );
          }
          return null;
        })}
      </svg>
    </div>
  );
}

function TaskExecutionEditor({
  canEdit,
  activity,
  targetId,
  item,
  onSaved,
}: {
  canEdit: boolean;
  activity: Activity;
  targetId: string;
  item: WorkspaceItem;
  onSaved: () => Promise<void>;
}) {
  const confirmedSignups = activity.signups.filter((signup) => signup.status === "CONFIRMED" && signup.character);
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
        entries: entries.map(({ key: _key, ...entry }) => ({
          ...entry,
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
  const addEntry = () =>
    setEntries((current) => [
      ...current,
      {
        key: crypto.randomUUID(),
        signupId: "",
        orderIndex: current.length,
        offsetMs: 0,
        windowMs: null,
        phaseLabel: null,
        occurrence: 0,
        reminderMs: null,
      },
    ]);
  const updateEntry = (index: number, patch: Partial<EntryDraft>) =>
    setEntries((current) =>
      current.map((entry, entryIndex) => (entryIndex === index ? { ...entry, ...patch } : entry)),
    );
  const moveEntry = (index: number, direction: -1 | 1) => {
    setEntries((current) => {
      const nextIndex = index + direction;
      if (nextIndex < 0 || nextIndex >= current.length) return current;
      const next = [...current];
      const [entry] = next.splice(index, 1);
      if (!entry) return current;
      next.splice(nextIndex, 0, entry);
      return next.map((row, orderIndex) => ({ ...row, orderIndex }));
    });
  };
  return (
    <Card>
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
        <div className="flex flex-col gap-2">
          <div className="flex items-center justify-between gap-2">
            <h3 className="font-medium">人员安排</h3>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={!canEdit || !confirmedSignups.length}
              onClick={addEntry}
            >
              <Plus data-icon="inline-start" />
              添加成员
            </Button>
          </div>
          {!confirmedSignups.length ? (
            <p className="text-sm text-muted-foreground">最终名单中暂无可分配成员。</p>
          ) : null}
          {entries.map((entry, index) => {
            const assignedSignup = confirmedSignups.find((signup) => signup.id === entry.signupId);
            return (
              <div key={entry.key} className="flex flex-col gap-2 rounded-lg border p-3">
                {assignedSignup?.character ? (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-md bg-muted/40 px-2 py-1.5">
                    <UserIdentity user={assignedSignup.member} />
                    <CharacterIdentity character={assignedSignup.character} />
                  </div>
                ) : null}
                <div className="flex flex-wrap items-center gap-2">
                  <span className="min-w-16 text-xs font-medium text-muted-foreground">
                    {item.kind === "SEQUENCE"
                      ? `顺序 ${entry.orderIndex + 1}`
                      : item.kind === "TIMELINE"
                        ? `执行 ${index + 1}`
                        : `成员 ${index + 1}`}
                  </span>
                  <Select
                    value={entry.signupId || "__none__"}
                    isDisabled={!canEdit}
                    onValueChange={(value) => updateEntry(index, { signupId: value === "__none__" ? "" : value })}
                  >
                    <SelectTrigger aria-label={`第 ${index + 1} 项分配成员`} className="min-w-56 flex-1">
                      <SelectValue placeholder="选择已确认成员" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectGroup>
                        <SelectItem value="__none__" textValue="选择成员">
                          选择成员
                        </SelectItem>
                        {confirmedSignups.map((signup) => (
                          <SelectItem key={signup.id} value={signup.id}>
                            {signup.character?.name} · {signup.character?.realm}（{signup.memberName}）
                          </SelectItem>
                        ))}
                      </SelectGroup>
                    </SelectContent>
                  </Select>
                  {item.kind === "SEQUENCE" ? (
                    <>
                      <div className="flex items-center gap-2">
                        <FieldLabel
                          htmlFor={`sequence-order-${item.id}-${entry.key}`}
                          className="whitespace-nowrap text-xs"
                        >
                          顺序位次
                        </FieldLabel>
                        <Input
                          id={`sequence-order-${item.id}-${entry.key}`}
                          className="w-20"
                          type="number"
                          min="1"
                          max="501"
                          value={entry.orderIndex + 1}
                          disabled={!canEdit}
                          onChange={(event) =>
                            updateEntry(index, { orderIndex: Math.max(0, Number(event.target.value || 1) - 1) })
                          }
                        />
                      </div>
                      <Button
                        type="button"
                        size="icon-sm"
                        variant="ghost"
                        aria-label="上移顺序"
                        disabled={!canEdit || index === 0}
                        onClick={() => moveEntry(index, -1)}
                      >
                        <ArrowUp />
                      </Button>
                      <Button
                        type="button"
                        size="icon-sm"
                        variant="ghost"
                        aria-label="下移顺序"
                        disabled={!canEdit || index === entries.length - 1}
                        onClick={() => moveEntry(index, 1)}
                      >
                        <ArrowDown />
                      </Button>
                    </>
                  ) : null}
                  <Button
                    type="button"
                    size="icon-sm"
                    variant="ghost"
                    aria-label="移除此成员"
                    disabled={!canEdit}
                    onClick={() =>
                      setEntries((current) =>
                        current
                          .filter((_, entryIndex) => entryIndex !== index)
                          .map((row, orderIndex) => ({ ...row, orderIndex })),
                      )
                    }
                  >
                    <Trash2 />
                  </Button>
                </div>
                {item.kind === "TIMELINE" ? (
                  <div className="grid gap-2 sm:grid-cols-5">
                    <TimingInput
                      label="开战后秒数"
                      value={entry.offsetMs / 1000}
                      disabled={!canEdit}
                      onChange={(value) =>
                        updateEntry(index, { offsetMs: value === "" ? 0 : Math.round(value * 1000) })
                      }
                    />
                    <TimingInput
                      label="时间窗秒数"
                      value={entry.windowMs == null ? "" : entry.windowMs / 1000}
                      disabled={!canEdit}
                      onChange={(value) =>
                        updateEntry(index, { windowMs: value === "" ? null : Math.round(value * 1000) })
                      }
                    />
                    <TimingInput
                      label="施法序号"
                      value={entry.occurrence}
                      disabled={!canEdit}
                      onChange={(value) => updateEntry(index, { occurrence: value === "" ? 0 : value })}
                    />
                    <TimingInput
                      label="提前提醒秒数"
                      value={entry.reminderMs == null ? "" : entry.reminderMs / 1000}
                      disabled={!canEdit}
                      onChange={(value) =>
                        updateEntry(index, { reminderMs: value === "" ? null : Math.round(value * 1000) })
                      }
                    />
                    <div className="flex flex-col gap-1">
                      <FieldLabel htmlFor={`phase-${item.id}-${entry.key}`}>阶段</FieldLabel>
                      <Input
                        id={`phase-${item.id}-${entry.key}`}
                        value={entry.phaseLabel ?? ""}
                        disabled={!canEdit}
                        maxLength={64}
                        onChange={(event) => updateEntry(index, { phaseLabel: event.target.value || null })}
                      />
                    </div>
                  </div>
                ) : null}
              </div>
            );
          })}
        </div>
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
              {save.isPending ? (
                <LoaderCircle className="animate-spin" data-icon="inline-start" />
              ) : (
                <Save data-icon="inline-start" />
              )}
              保存本场安排
            </Button>
          </div>
        ) : null}
        {!canEdit ? (
          <p className="text-sm text-muted-foreground">活动已锁定、结束或当前用户无管理权限，人员安排只读。</p>
        ) : null}
      </CardContent>
    </Card>
  );
}

function TimingInput({
  label,
  value,
  disabled,
  onChange,
}: {
  label: string;
  value: number | string;
  disabled?: boolean;
  onChange: (value: number | "") => void;
}) {
  const id = useId();
  return (
    <div className="flex flex-col gap-1">
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <Input
        id={id}
        type="number"
        min="0"
        step="0.1"
        value={value}
        disabled={disabled}
        onChange={(event) => onChange(event.target.value === "" ? "" : Number(event.target.value))}
      />
    </div>
  );
}

function ActivityBossNoteEditor({
  canEdit,
  activity,
  targetId,
  note,
  onSaved,
}: {
  canEdit: boolean;
  activity: Activity;
  targetId: string;
  note: WorkspaceTarget["note"];
  onSaved: () => Promise<void>;
}) {
  const autoSaveTimeout = useRef<number | undefined>(undefined);
  const [baseRevision, setBaseRevision] = useState(note.revision);
  const [dirty, setDirty] = useState(false);
  const [hasLocalDraft, setHasLocalDraft] = useState(Boolean(note.draft));
  const draftRevisionRef = useRef(note.draft?.draftRevision ?? 0);
  const baseRevisionRef = useRef(note.revision);
  const dirtyRef = useRef(false);
  const editGenerationRef = useRef(0);
  const pendingDraftSaveRef = useRef<Promise<number> | null>(null);
  const [saveState, setSaveState] = useState<"idle" | "dirty" | "saving" | "saved" | "error">(
    note.draft ? "saved" : "idle",
  );
  const [error, setError] = useState<string>();
  const saveDraftRef = useRef<() => Promise<number>>(async () => 0);
  const externalNoteFingerprintRef = useRef("");
  const editor = useEditor({
    immediatelyRender: false,
    extensions: starterExtensions,
    content: (note.draft?.content ?? note.content) as JSONContent,
    editable: canEdit,
    editorProps: {
      attributes: { class: "tiptap-note-editor min-h-64 px-4 py-3 text-sm focus:outline-none" },
      handlePaste: (_view, event) => {
        if (
          [...(event.clipboardData?.items ?? [])].some((item) => item.kind === "file" || item.type.startsWith("image/"))
        ) {
          event.preventDefault();
          toast.info("战术笔记暂不支持粘贴图片或文件");
          return true;
        }
        return false;
      },
      handleDrop: (_view, event) => {
        if ([...(event.dataTransfer?.files ?? [])].length) {
          event.preventDefault();
          toast.info("战术笔记暂不支持拖放图片或文件");
          return true;
        }
        return false;
      },
    },
    onUpdate: () => {
      editGenerationRef.current += 1;
      dirtyRef.current = true;
      setDirty(true);
      setSaveState("dirty");
      setError(undefined);
      if (autoSaveTimeout.current) window.clearTimeout(autoSaveTimeout.current);
      autoSaveTimeout.current = window.setTimeout(() => {
        void saveDraftRef.current().catch(() => undefined);
      }, 800);
    },
  });
  useEffect(() => {
    editor?.setEditable(canEdit);
  }, [editor, canEdit]);
  useEffect(() => {
    if (!editor) return;
    const next = note.draft?.content ?? note.content;
    const nextFingerprint = JSON.stringify({
      revision: note.revision,
      draftRevision: note.draft?.draftRevision ?? null,
    });
    if (
      dirtyRef.current ||
      pendingDraftSaveRef.current ||
      (externalNoteFingerprintRef.current !== "" && externalNoteFingerprintRef.current !== nextFingerprint)
    ) {
      return;
    }
    externalNoteFingerprintRef.current = nextFingerprint;
    draftRevisionRef.current = note.draft?.draftRevision ?? 0;
    baseRevisionRef.current = note.revision;
    dirtyRef.current = false;
    setBaseRevision(note.revision);
    setDirty(false);
    setHasLocalDraft(Boolean(note.draft));
    setSaveState(note.draft ? "saved" : "idle");
    editor.commands.setContent(next as JSONContent, { emitUpdate: false });
  }, [editor, note]);

  const saveDraftMutation = useMutation({
    mutationFn: (body: z.infer<typeof activityBossNoteDraftSaveSchema>) =>
      apiRequest(
        `/tactics/activities/${activity.id}/targets/${targetId}/note/draft`,
        activityBossNoteDraftSaveResultSchema,
        { method: "PUT", body: JSON.stringify(body) },
      ),
    onSuccess: () => {
      setHasLocalDraft(true);
      setError(undefined);
    },
    onError: (reason) => {
      setSaveState("error");
      setError(reason.message);
    },
  });
  const commitMutation = useMutation({
    mutationFn: (body: z.infer<typeof activityBossNoteCommitSchema>) =>
      apiRequest(
        `/tactics/activities/${activity.id}/targets/${targetId}/note/commit`,
        activityBossNoteCommitResultSchema,
        { method: "POST", body: JSON.stringify(body) },
      ),
    onSuccess: async (result) => {
      toast.success("本场 Boss 笔记已保存");
      setDirty(false);
      dirtyRef.current = false;
      draftRevisionRef.current = 0;
      baseRevisionRef.current = result.revision;
      setBaseRevision(result.revision);
      setHasLocalDraft(false);
      await onSaved();
    },
    onError: (reason) => {
      setSaveState("error");
      setError(reason.message);
      toast.error("正式笔记提交失败", { description: reason.message });
    },
  });
  const discardMutation = useMutation({
    mutationFn: (draftRevisionToDelete: number) =>
      apiRequest(
        `/tactics/activities/${activity.id}/targets/${targetId}/note/draft`,
        activityBossNoteDraftDeleteResultSchema,
        { method: "DELETE", body: JSON.stringify({ draftRevision: draftRevisionToDelete }) },
      ),
    onSuccess: async () => {
      toast.success("个人草稿已丢弃");
      draftRevisionRef.current = 0;
      dirtyRef.current = false;
      setDirty(false);
      setHasLocalDraft(false);
      editor?.commands.setContent(note.content as JSONContent, { emitUpdate: false });
      await onSaved();
    },
    onError: (reason) => {
      setError(reason.message);
      toast.error("丢弃草稿失败", { description: reason.message });
    },
  });

  const saveDraft = useCallback(() => {
    if (pendingDraftSaveRef.current) return pendingDraftSaveRef.current;
    const saveCurrentDraft = async () => {
      while (dirtyRef.current) {
        if (!editor) return draftRevisionRef.current;
        const submittedGeneration = editGenerationRef.current;
        const parsed = tiptapNoteDocumentSchema.safeParse(editor.getJSON());
        if (!parsed.success) {
          const message = parsed.error.issues[0]?.message ?? "笔记内容格式无效";
          setError(message);
          setSaveState("error");
          throw new Error(message);
        }
        setSaveState("saving");
        const result = await saveDraftMutation.mutateAsync({
          baseNoteRevision: baseRevisionRef.current,
          draftRevision: draftRevisionRef.current,
          content: parsed.data,
        });
        draftRevisionRef.current = result.draftRevision;
        if (submittedGeneration === editGenerationRef.current) {
          dirtyRef.current = false;
          setDirty(false);
          setSaveState("saved");
        } else {
          setSaveState("dirty");
        }
      }
      return draftRevisionRef.current;
    };
    const pending = saveCurrentDraft().finally(() => {
      pendingDraftSaveRef.current = null;
    });
    pendingDraftSaveRef.current = pending;
    return pending;
  }, [editor, saveDraftMutation]);
  saveDraftRef.current = saveDraft;
  useEffect(
    () => () => {
      if (autoSaveTimeout.current) window.clearTimeout(autoSaveTimeout.current);
      if (canEdit && dirtyRef.current) {
        void saveDraftRef.current().catch(() => undefined);
      }
    },
    [canEdit],
  );

  const commit = async () => {
    try {
      const revision = dirtyRef.current ? await saveDraft() : draftRevisionRef.current;
      if (!revision) return setError("没有可提交的草稿");
      await commitMutation.mutateAsync({ baseNoteRevision: baseRevisionRef.current, draftRevision: revision });
    } catch {
      // Mutation errors are surfaced by the mutation callbacks and leave the local document intact.
    }
  };
  const insertSecureLink = () => {
    if (!editor) return;
    const input = window.prompt("输入 HTTPS 链接地址");
    if (!input) return;
    try {
      const url = new URL(input.trim());
      if (url.protocol !== "https:") throw new Error("仅允许 HTTPS 链接");
      editor.chain().focus().setLink({ href: url.toString() }).run();
    } catch {
      toast.error("链接地址无效", { description: "笔记链接必须以 https:// 开头。" });
    }
  };
  const toolbar: { label: string; icon: ReactNode; action: () => void; active?: boolean }[] = editor
    ? [
        {
          label: "正文",
          icon: <AlignLeft />,
          action: () => editor.chain().focus().setParagraph().run(),
          active: editor.isActive("paragraph"),
        },
        {
          label: "标题一",
          icon: <Heading1 />,
          action: () => editor.chain().focus().toggleHeading({ level: 1 }).run(),
          active: editor.isActive("heading", { level: 1 }),
        },
        {
          label: "标题二",
          icon: <Heading2 />,
          action: () => editor.chain().focus().toggleHeading({ level: 2 }).run(),
          active: editor.isActive("heading", { level: 2 }),
        },
        {
          label: "标题三",
          icon: <Heading3 />,
          action: () => editor.chain().focus().toggleHeading({ level: 3 }).run(),
          active: editor.isActive("heading", { level: 3 }),
        },
        {
          label: "粗体",
          icon: <Bold />,
          action: () => editor.chain().focus().toggleBold().run(),
          active: editor.isActive("bold"),
        },
        {
          label: "斜体",
          icon: <Italic />,
          action: () => editor.chain().focus().toggleItalic().run(),
          active: editor.isActive("italic"),
        },
        {
          label: "下划线",
          icon: <UnderlineIcon />,
          action: () => editor.chain().focus().toggleUnderline().run(),
          active: editor.isActive("underline"),
        },
        {
          label: "删除线",
          icon: <Strikethrough />,
          action: () => editor.chain().focus().toggleStrike().run(),
          active: editor.isActive("strike"),
        },
        {
          label: "行内代码",
          icon: <Code />,
          action: () => editor.chain().focus().toggleCode().run(),
          active: editor.isActive("code"),
        },
        {
          label: "插入 HTTPS 链接",
          icon: <Link2 />,
          action: insertSecureLink,
          active: editor.isActive("link"),
        },
        {
          label: "项目符号列表",
          icon: <List />,
          action: () => editor.chain().focus().toggleBulletList().run(),
          active: editor.isActive("bulletList"),
        },
        {
          label: "编号列表",
          icon: <ListOrdered />,
          action: () => editor.chain().focus().toggleOrderedList().run(),
          active: editor.isActive("orderedList"),
        },
        {
          label: "引用",
          icon: <Quote />,
          action: () => editor.chain().focus().toggleBlockquote().run(),
          active: editor.isActive("blockquote"),
        },
        { label: "撤销", icon: <Undo2 />, action: () => editor.chain().focus().undo().run() },
        { label: "重做", icon: <Redo2 />, action: () => editor.chain().focus().redo().run() },
      ]
    : [];

  return (
    <Card>
      <CardHeader>
        <CardTitle>本场 Boss 笔记</CardTitle>
        <CardDescription>
          个人草稿自动保存；点击“保存正式笔记”后，正式内容才会对其他成员可见。不支持图片和附件。
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        {canEdit && editor ? (
          <div className="flex flex-wrap gap-1 rounded-md border bg-muted/30 p-2">
            {toolbar.map((tool) => (
              <Button
                key={tool.label}
                type="button"
                size="icon-sm"
                variant={tool.active ? "secondary" : "ghost"}
                aria-label={tool.label}
                title={tool.label}
                disabled={!editor.isEditable}
                onClick={tool.action}
              >
                {tool.icon}
              </Button>
            ))}
          </div>
        ) : null}
        <div className={`min-h-64 rounded-md border bg-background ${canEdit ? "" : "p-4"}`}>
          {canEdit ? <EditorContent editor={editor} /> : <TiptapReadonly content={note.content} />}
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            {saveState === "saving" ? (
              <>
                <LoaderCircle className="size-3 animate-spin" />
                正在保存草稿…
              </>
            ) : null}
            {saveState === "saved" ? (
              <>
                <Check className="size-3" />
                草稿已保存 · 正式版本 {baseRevision}
              </>
            ) : null}
            {saveState === "dirty" ? (
              <>
                <CircleAlert className="size-3" />
                有未保存更改
              </>
            ) : null}
            {saveState === "error" ? (
              <>
                <CircleAlert className="size-3 text-destructive" />
                保存失败
              </>
            ) : null}
            {note.updatedBy ? <span>正式笔记由 {note.updatedBy.name} 更新</span> : null}
          </div>
          {canEdit ? (
            <div className="flex gap-2">
              {hasLocalDraft ? (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={discardMutation.isPending || saveDraftMutation.isPending || dirty}
                  onClick={() => {
                    const draftRevisionToDelete = draftRevisionRef.current;
                    if (draftRevisionToDelete > 0) discardMutation.mutate(draftRevisionToDelete);
                  }}
                >
                  <Trash2 data-icon="inline-start" />
                  丢弃我的草稿
                </Button>
              ) : null}
              <Button
                type="button"
                size="sm"
                disabled={commitMutation.isPending || saveDraftMutation.isPending || (!dirty && !hasLocalDraft)}
                onClick={() => void commit()}
              >
                {commitMutation.isPending ? (
                  <LoaderCircle className="animate-spin" data-icon="inline-start" />
                ) : (
                  <Save data-icon="inline-start" />
                )}
                保存正式笔记
              </Button>
            </div>
          ) : null}
        </div>
        {error ? (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        ) : null}
        {!canEdit ? <p className="text-xs text-muted-foreground">只读 · 正式笔记修订 {note.revision}</p> : null}
      </CardContent>
    </Card>
  );
}

function TiptapReadonly({ content }: { content: WorkspaceTarget["note"]["content"] }) {
  const editor = useEditor({
    immediatelyRender: false,
    extensions: starterExtensions,
    content: content as JSONContent,
    editable: false,
    editorProps: { attributes: { class: "tiptap-note-readonly min-h-64 text-sm leading-7 focus:outline-none" } },
  });
  return <EditorContent editor={editor} />;
}

function taskKindLabel(kind: WorkspaceItem["kind"]) {
  return kind === "ASSIGNMENT" ? "普通分配" : kind === "SEQUENCE" ? "顺序任务" : "时序任务";
}
