/** 技能手册难度及游戏手册文本中的难度条件 ID。 */
export const mechanicDifficultyOptions = [
  { value: "NORMAL", label: "普通难度", bodyConditionId: null },
  { value: "HEROIC", label: "英雄难度", bodyConditionId: "15" },
  { value: "MYTHIC", label: "史诗难度", bodyConditionId: "16" },
] as const;

export type MechanicDifficulty = (typeof mechanicDifficultyOptions)[number]["value"];
export type MechanicDifficultyMarker = "15" | "16";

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

/** 解析并选择 `$?DIFF15|DIFF16[史诗/英雄内容][其他难度内容]` 的当前分支。 */
export function resolveDifficultyTernary(
  source: string,
  difficulty: MechanicDifficulty,
): { content: string; length: number } | null {
  const match = source.match(/^\$\?((?:DIFF\d+)(?:\|DIFF\d+)*)[ \t]*/iu);
  if (!match) return null;

  const firstOpen = match[0].length;
  const first = readBracketContent(source, firstOpen);
  if (!first) return null;
  const secondOpen = first.end;
  const second = readBracketContent(source, secondOpen);
  if (!second) return null;

  const selectedId = mechanicDifficultyOptions.find((option) => option.value === difficulty)?.bodyConditionId;
  const allowedIds = new Set(match[1]?.match(/\d+/gu) ?? []);
  const content = selectedId && allowedIds.has(selectedId) ? first.content : second.content;
  return { content, length: second.end };
}

function readBracketContent(source: string, openIndex: number): { content: string; end: number } | null {
  if (source[openIndex] !== "[") return null;
  let depth = 1;
  for (let index = openIndex + 1; index < source.length; index += 1) {
    if (source[index] === "[") depth += 1;
    else if (source[index] === "]") {
      depth -= 1;
      if (depth === 0) return { content: source.slice(openIndex + 1, index), end: index + 1 };
    }
  }
  return null;
}

/** 从手册文本中提取英雄/史诗条件编号；用于识别带有难度差异的章节分支。 */
export function getMechanicDifficultyMarkers(value: string | null | undefined): Set<MechanicDifficultyMarker> {
  const markers = new Set<MechanicDifficultyMarker>();
  for (const match of (value ?? "").matchAll(/\$\[!([\d,]+)/gu)) {
    const ids = match[1]?.split(",") ?? [];
    if (ids.includes("15")) markers.add("15");
    if (ids.includes("16")) markers.add("16");
  }
  return markers;
}

/** 去掉与当前难度不符的英雄/史诗条件块，保留符合条件的原始宏供富文本解析器展开。 */
export function filterMechanicDescription(
  value: string | null | undefined,
  difficulty: MechanicDifficulty,
): string | null {
  if (!value?.trim()) return null;
  const selectedId = mechanicDifficultyOptions.find((option) => option.value === difficulty)?.bodyConditionId;
  const filtered = value.replace(/\$\[(![\d,]+)([\s\S]*?)\$\]/gu, (block, condition: string) => {
    const ids = condition.slice(1).split(",");
    const hasKnownDifficulty = ids.includes("15") || ids.includes("16");
    if (!hasKnownDifficulty) return block;
    return selectedId && ids.includes(selectedId) ? block : "";
  });
  return filtered.trim() ? filtered : null;
}

/** 按段落合并多个机制分支的描述，过滤其他难度并移除重复段落。 */
export function mergeMechanicDescriptions(
  values: Array<string | null | undefined>,
  difficulty: MechanicDifficulty,
): string | null {
  const paragraphs: string[] = [];
  const seen = new Set<string>();

  for (const value of values) {
    const filtered = filterMechanicDescription(value, difficulty);
    if (!filtered) continue;
    for (const paragraph of splitDescriptionParagraphs(filtered)) {
      const normalized = paragraph.replace(/\s+/gu, " ").trim();
      if (!normalized || seen.has(normalized)) continue;
      seen.add(normalized);
      paragraphs.push(paragraph.trim());
    }
  }

  return paragraphs.length ? paragraphs.join("\r\n\r\n") : null;
}

/** 仅在条件宏之外按空行拆段，避免切坏 `$[...]` 中的多行说明。 */
function splitDescriptionParagraphs(value: string): string[] {
  const paragraphs: string[] = [];
  let paragraph = "";
  for (let index = 0; index < value.length; ) {
    if (value.startsWith("$[", index)) {
      const close = value.indexOf("$]", index + 2);
      if (close >= 0) {
        paragraph += value.slice(index, close + 2);
        index = close + 2;
        continue;
      }
    }
    const newline = value.slice(index).match(/^(?:\r?\n[ \t]*){2,}/u)?.[0];
    if (newline) {
      if (paragraph.trim()) paragraphs.push(paragraph.trim());
      paragraph = "";
      index += newline.length;
      continue;
    }
    paragraph += value[index];
    index += 1;
  }
  if (paragraph.trim()) paragraphs.push(paragraph.trim());
  return paragraphs;
}
