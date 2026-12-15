/** 技能手册难度及游戏手册文本中的难度条件 ID。 */
export const mechanicDifficultyOptions = [
  { value: "NORMAL", label: "普通难度", bodyConditionId: null },
  { value: "HEROIC", label: "英雄难度", bodyConditionId: "15" },
  { value: "MYTHIC", label: "史诗难度", bodyConditionId: "16" },
] as const;

export type MechanicDifficulty = (typeof mechanicDifficultyOptions)[number]["value"];

/** 将章节说明中的难度条件编号映射为对应的手册筛选项。 */
export function mechanicDifficultiesFromCondition(condition: string): MechanicDifficulty[] | null {
  if (!condition.startsWith("!")) return null;
  const ids = condition.slice(1).split(",");
  const difficulties = mechanicDifficultyOptions
    .filter((option) => option.bodyConditionId !== null && ids.includes(option.bodyConditionId))
    .map((option) => option.value);
  return difficulties.length ? difficulties : null;
}

/** 获取难度筛选项的中文名称。 */
export function getMechanicDifficultyLabel(difficulty: MechanicDifficulty): string {
  return mechanicDifficultyOptions.find((option) => option.value === difficulty)?.label ?? "普通难度";
}
