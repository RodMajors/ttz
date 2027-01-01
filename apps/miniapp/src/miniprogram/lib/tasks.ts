import type { ActivityTacticTarget, TaskSave } from "./contracts";
export type Task = ActivityTacticTarget["items"][number];
export type Execution = NonNullable<Task["execution"]>;
export type DraftEntry = {
  key: string;
  signupId: string;
  name: string;
  phaseLabel: string;
  occurrence: string;
  offset: string;
  window: string;
  reminder: string;
};
export const kindLabels = { POSITIONING: "站位", ASSIGNMENT: "分工", SEQUENCE: "轮次", TIMELINE: "时间轴" };
export function seconds(value: number | null | undefined) {
  return value == null ? "" : String(value / 1000);
}
export function displayTime(milliseconds: number) {
  const minutes = Math.floor(milliseconds / 60000);
  const remainder = milliseconds % 60000;
  return `${String(minutes).padStart(2, "0")}:${remainder < 10000 ? "0" : ""}${seconds(remainder)}`;
}
export function toDraft(item: Task): DraftEntry[] {
  return (item.execution?.entries ?? []).map((entry) => ({
    key: entry.id,
    signupId: entry.signupId,
    name: entry.character.name,
    phaseLabel: entry.phaseLabel ?? "",
    occurrence: String(entry.occurrence),
    offset: seconds(entry.offsetMs),
    window: seconds(entry.windowMs),
    reminder: seconds(entry.reminderMs),
  }));
}
function duration(value: string) {
  if (!/^\d+(\.\d{1,3})?$/.test(value) || Number(value) > 86400)
    throw new Error("时间请填写 0 至 86400 秒，最多三位小数");
  return Math.round(Number(value) * 1000);
}
export function buildTaskSave(item: Task, entries: DraftEntry[], notes: string): TaskSave {
  if (item.kind === "POSITIONING") throw new Error("站位图请在网站编辑");
  return {
    revision: item.execution?.revision ?? 0,
    notes: notes.trim() || null,
    entries: entries.map((entry, orderIndex) => {
      if (!/^\d+$/.test(entry.occurrence || "0") || Number(entry.occurrence) > 65535)
        throw new Error("施法次数请填写 0 至 65535 的整数");
      const timeline = item.kind === "TIMELINE";
      return {
        orderIndex,
        signupId: entry.signupId,
        occurrence: Number(entry.occurrence || 0),
        offsetMs: timeline ? duration(entry.offset) : 0,
        windowMs: timeline && entry.window ? duration(entry.window) : null,
        reminderMs: timeline && entry.reminder ? duration(entry.reminder) : null,
        phaseLabel: timeline ? entry.phaseLabel.trim() || null : null,
      };
    }),
  };
}
