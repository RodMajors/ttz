import { apiRequest, MiniappApiError } from "../../lib/api";
import { requireMember, showError } from "../../lib/auth";
import type { ActivityDetail, ActivityTacticTarget } from "../../lib/contracts";
import {
  buildTaskSave,
  type DraftEntry,
  displayTime,
  type Execution,
  kindLabels,
  seconds,
  toDraft,
} from "../../lib/tasks";

interface NoteNode {
  type: string;
  text?: string;
  content?: NoteNode[];
  attrs?: { src?: string };
}
function readNote(node: NoteNode, images: string[]): string {
  if (node.type === "image" && node.attrs?.src?.startsWith("https://")) images.push(node.attrs.src);
  if (node.type === "hardBreak") return "\n";
  const body = node.text ?? node.content?.map((child) => readNote(child, images)).join("") ?? "";
  return ["paragraph", "heading", "codeBlock"].includes(node.type) ? `${body}\n` : body;
}
function targetRow(target: ActivityTacticTarget, me: string) {
  const images: string[] = [];
  const note = readNote(target.note.content as NoteNode, images).trim();
  const items = target.items
    .filter((item) => !item.archivedAt || item.execution)
    .map((item) => ({
      id: item.id,
      label: item.label,
      kind: kindLabels[item.kind],
      position: item.kind === "POSITIONING",
      description: item.description || item.encounterSection?.title || item.playerSpell?.name || "",
      notes: item.execution?.notes || "",
      entries: (item.execution?.entries ?? []).map((entry, index) => {
        const timeline = item.kind === "TIMELINE";
        return {
          id: entry.id,
          me: entry.member.id === me,
          name: entry.character.name,
          prefix: timeline ? displayTime(entry.offsetMs) : item.kind === "SEQUENCE" ? `第 ${index + 1} 位` : "",
          detail: [
            entry.phaseLabel,
            entry.occurrence ? `第 ${entry.occurrence} 次` : "",
            entry.windowMs != null ? `持续 ${seconds(entry.windowMs)} 秒` : "",
            entry.reminderMs != null ? `提前 ${seconds(entry.reminderMs)} 秒` : "",
          ]
            .filter(Boolean)
            .join(" · "),
        };
      }),
    }));
  return { title: target.bossName, strategy: target.strategyName || "未指定打法", items, note, images };
}
Page({
  targets: [] as ActivityTacticTarget[],
  me: "",
  counter: 0,
  data: {
    id: "",
    bosses: [] as string[],
    index: 0,
    target: null as ReturnType<typeof targetRow> | null,
    loading: true,
    error: "",
    canEdit: false,
    editing: "",
    entries: [] as DraftEntry[],
    notes: "",
    timeline: false,
    people: [] as { id: string; label: string; name: string }[],
    title: "",
    busy: false,
    editError: "",
    conflict: false,
  },
  onLoad(options: Record<string, string | undefined>) {
    this.setData({ id: options.id || "" });
    void this.load();
  },
  async onPullDownRefresh() {
    try {
      if (!this.data.editing) await this.load();
    } finally {
      wx.stopPullDownRefresh();
    }
  },
  async load() {
    this.setData({ loading: !this.data.target, error: "" });
    try {
      const user = await requireMember();
      if (!user) return;
      const { id } = this.data;
      if (!/^\d+$/.test(id)) throw new Error("活动不存在");
      const [targets, activity] = await Promise.all([
        apiRequest<ActivityTacticTarget[]>(`/tactics/activities/${id}/execution`),
        apiRequest<ActivityDetail>(`/activities/${id}`),
      ]);
      const selected = this.targets[this.data.index]?.targetId;
      const index = Math.max(
        0,
        targets.findIndex((target) => target.targetId === selected),
      );
      this.me = user.id;
      this.targets = targets;
      const canEdit =
        activity.canManage &&
        !activity.rosterLockedAt &&
        (activity.status === "DRAFT" || (activity.status === "PUBLISHED" && Date.parse(activity.endAt) > Date.now()));
      const people = canEdit
        ? activity.signups.flatMap((row) =>
            row.status === "CONFIRMED" && row.character
              ? [
                  {
                    id: row.id,
                    name: row.character.name,
                    label: `${row.character.name} · ${row.character.className} · ${row.memberName}`,
                  },
                ]
              : [],
          )
        : [];
      this.setData({
        bosses: targets.map((target) => target.bossName),
        people,
        canEdit,
        index,
        target: targets.length ? targetRow(targets[index], this.me) : null,
      });
    } catch (error) {
      this.setData({ error: showError(error, "读取打法失败") });
    } finally {
      this.setData({ loading: false });
    }
  },
  choose(event: WechatMiniprogram.PickerChange) {
    const index = Number(event.detail.value);
    this.setData({ index, target: targetRow(this.targets[index], this.me) });
  },
  preview(event: WechatMiniprogram.TouchEvent) {
    wx.previewImage({ current: event.currentTarget.dataset.src, urls: this.data.target?.images ?? [] });
  },
  position(event: WechatMiniprogram.TouchEvent) {
    const target = this.targets[this.data.index];
    const item = target.items.find(
      (row) => row.id === String(event.currentTarget.dataset.id) && row.kind === "POSITIONING",
    );
    if (!item) return;
    wx.navigateTo({ url: `/pages/position/index?activity=${this.data.id}&target=${target.targetId}&item=${item.id}` });
  },
  edit(event: WechatMiniprogram.TouchEvent) {
    if (!this.data.canEdit) return;
    const item = this.targets[this.data.index].items.find((row) => row.id === String(event.currentTarget.dataset.id));
    if (!item || item.kind === "POSITIONING") return;
    this.setData({
      editing: item.id,
      title: item.label,
      timeline: item.kind === "TIMELINE",
      entries: toDraft(item),
      notes: item.execution?.notes ?? "",
      editError: "",
      conflict: false,
    });
    wx.pageScrollTo({ scrollTop: 0, duration: 0 });
  },
  add(event: WechatMiniprogram.PickerChange) {
    const person = this.data.people[Number(event.detail.value)];
    if (!person || this.data.busy || this.data.entries.length >= 200) return;
    const entry = {
      key: `new-${this.counter++}`,
      signupId: person.id,
      name: person.name,
      offset: "0",
      window: "",
      reminder: "",
      phaseLabel: "",
      occurrence: "",
    };
    this.setData({ entries: [...this.data.entries, entry] });
  },
  adjust(event: WechatMiniprogram.TouchEvent) {
    if (this.data.busy) return;
    const { index, action } = event.currentTarget.dataset;
    const current = Number(index);
    const entries = this.data.entries.slice();
    if (action === "remove") entries.splice(current, 1);
    else {
      const next = current + (action === "up" ? -1 : 1);
      if (!entries[next]) return;
      [entries[current], entries[next]] = [entries[next], entries[current]];
    }
    this.setData({ entries });
  },
  field(event: WechatMiniprogram.Input) {
    if (this.data.busy) return;
    const { index, field } = event.currentTarget.dataset;
    this.setData({ [`entries[${index}].${field}`]: event.detail.value });
  },
  note(event: WechatMiniprogram.Input) {
    if (this.data.busy) return;
    this.setData({ notes: event.detail.value });
  },
  cancel() {
    if (this.data.busy) return;
    const reload = this.data.conflict;
    this.setData({ editing: "", entries: [], editError: "", conflict: false });
    if (reload) void this.load();
  },
  async save() {
    const { id, editing, index, entries, notes, busy, canEdit, conflict } = this.data;
    if (busy || !canEdit || !editing || conflict) return;
    const target = this.targets[index];
    const item = target.items.find((task) => task.id === editing);
    if (!item) return;
    this.setData({ busy: true, editError: "" });
    try {
      const data = buildTaskSave(item, entries, notes);
      item.execution = await apiRequest<Execution>(
        `/tactics/activities/${id}/targets/${target.targetId}/items/${item.id}/execution`,
        { method: "PUT", data },
      );
      this.setData({ editing: "", entries: [], target: targetRow(target, this.me) });
      wx.showToast({ title: "本场安排已保存", icon: "success" });
    } catch (error) {
      this.setData({
        editError: showError(error, "保存失败"),
        conflict: error instanceof MiniappApiError && error.statusCode === 409,
      });
    } finally {
      this.setData({ busy: false });
    }
  },
});
