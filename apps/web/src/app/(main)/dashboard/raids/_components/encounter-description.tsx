import {
  getMechanicDifficultyLabel,
  type MechanicDifficulty,
  mechanicDifficultiesFromCondition,
  resolveDifficultyTernary,
} from "@ttz/contracts/mechanic-difficulty";
import type { ReactNode } from "react";
import { GameIcon } from "@/components/game-icon";
import { Badge } from "@/components/ui/badge";

type DescriptionNode =
  | { key: string; kind: "text"; value: string }
  | { key: string; kind: "break" }
  | { key: string; kind: "bullet" }
  | { key: string; kind: "color"; value: string; children: DescriptionNode[] }
  | { key: string; kind: "link"; target: string; children: DescriptionNode[] }
  | { key: string; kind: "expression"; children: DescriptionNode[] }
  | { key: string; kind: "texture"; label: string; src: string | null }
  | { key: string; kind: "condition"; condition: string; children: DescriptionNode[] };

const macroLabels: Record<string, string> = {
  A: "范围",
  a: "范围",
  s: "效果数值",
  d: "持续时间",
  t: "周期",
  c: "资源消耗",
  x: "数量",
  f: "倍率",
};

/** 安全解析遭遇手册文本中的常用 UI 转义、法术链接与描述参数标记。 */
export function EncounterDescription({
  value,
  spellsById,
  spellDescriptionsById,
  texturesByPath,
  difficulty,
  rootSpellId,
}: {
  value: string | null;
  spellsById: ReadonlyMap<number, string>;
  spellDescriptionsById: ReadonlyMap<number, string | null>;
  texturesByPath: ReadonlyMap<string, string>;
  difficulty: MechanicDifficulty;
  rootSpellId?: number | null;
}) {
  if (!value?.trim()) return null;
  const nodes = parseDescription(
    value,
    spellsById,
    spellDescriptionsById,
    texturesByPath,
    difficulty,
    "description",
    rootSpellId ? [rootSpellId] : [],
  );
  if (!nodes.length) return null;
  return <div className="whitespace-pre-wrap text-sm leading-6">{renderNodes(nodes)}</div>;
}

function parseDescription(
  source: string,
  spellsById: ReadonlyMap<number, string>,
  spellDescriptionsById: ReadonlyMap<number, string | null>,
  texturesByPath: ReadonlyMap<string, string>,
  difficulty: MechanicDifficulty,
  scope = "description",
  expansionPath: readonly number[] = [],
): DescriptionNode[] {
  const nodes: DescriptionNode[] = [];
  let text = "";
  const flush = () => {
    if (text) nodes.push({ key: `${scope}-${nodes.length}`, kind: "text", value: text });
    text = "";
  };

  for (let index = 0; index < source.length; ) {
    const rest = source.slice(index);

    if (rest.startsWith("$bullet;") || rest.startsWith("$bullet")) {
      flush();
      nodes.push({ key: `${scope}-${nodes.length}`, kind: "bullet" });
      index += rest.startsWith("$bullet;") ? 8 : 7;
      continue;
    }

    const spellReference = rest.match(/^\$@(spellname|spelldesc)(\d+)/iu);
    if (spellReference) {
      flush();
      const [, referenceType, spellIdRaw] = spellReference;
      const spellId = Number(spellIdRaw);
      const spellName = spellsById.get(spellId)?.trim() || undefined;
      if (referenceType?.toLocaleLowerCase() === "spellname") {
        nodes.push({
          key: `${scope}-${nodes.length}`,
          kind: "text",
          value: spellName ?? `未知技能（${spellId}）`,
        });
      } else {
        const description = spellDescriptionsById.get(spellId);
        if (description?.trim() && !expansionPath.includes(spellId) && expansionPath.length < 8) {
          const key = `${scope}-${nodes.length}`;
          nodes.push(
            ...parseDescription(description, spellsById, spellDescriptionsById, texturesByPath, difficulty, key, [
              ...expansionPath,
              spellId,
            ]),
          );
        } else {
          nodes.push({
            key: `${scope}-${nodes.length}`,
            kind: "text",
            value: expansionPath.includes(spellId)
              ? `【循环技能描述：${spellName ?? spellId}】`
              : `【技能描述缺失：${spellName ?? spellId}】`,
          });
        }
      }
      index += spellReference[0].length;
      continue;
    }

    const difficultyTernary = resolveDifficultyTernary(rest, difficulty);
    if (difficultyTernary) {
      flush();
      const key = `${scope}-${nodes.length}`;
      nodes.push(
        ...parseDescription(
          difficultyTernary.content,
          spellsById,
          spellDescriptionsById,
          texturesByPath,
          difficulty,
          key,
          expansionPath,
        ),
      );
      index += difficultyTernary.length;
      continue;
    }

    if (rest.startsWith("$[")) {
      const close = source.indexOf("$]", index + 2);
      if (close >= 0) {
        // 条件块自身是 block 并带有上下间距，吞掉合并段落留下的边界换行，避免额外空白行。
        text = text.replace(/(?:\r?\n[ \t]*)+$/u, "");
        flush();
        const raw = source.slice(index + 2, close);
        const conditionMatch = raw.match(/^(!?[0-9]+(?:,[0-9]+)*)/u);
        const condition = conditionMatch?.[1] ?? "条件文本";
        const conditionDifficulties = mechanicDifficultiesFromCondition(condition);
        let content = conditionMatch ? raw.slice(conditionMatch[0].length) : raw;
        content = content.replace(/^\r?\n(?:\r?\n)?/u, "");
        if (conditionDifficulties && !conditionDifficulties.includes(difficulty)) {
          flush();
          index = skipLineBreaks(source, close + 2);
          continue;
        }
        const key = `${scope}-${nodes.length}`;
        nodes.push({
          key,
          kind: "condition",
          condition,
          children: parseDescription(
            content,
            spellsById,
            spellDescriptionsById,
            texturesByPath,
            difficulty,
            key,
            expansionPath,
          ),
        });
        index = skipLineBreaks(source, close + 2);
        continue;
      }
    }

    if (rest.startsWith("|c") && /^\|c[\da-fA-F]{8}/u.test(rest)) {
      const reset = source.indexOf("|r", index + 10);
      if (reset >= 0) {
        flush();
        const color = source.slice(index + 2, index + 10);
        const key = `${scope}-${nodes.length}`;
        nodes.push({
          key,
          kind: "color",
          value: color,
          children: parseDescription(
            source.slice(index + 10, reset),
            spellsById,
            spellDescriptionsById,
            texturesByPath,
            difficulty,
            key,
            expansionPath,
          ),
        });
        index = reset + 2;
        continue;
      }
    }

    if (rest.startsWith("|H")) {
      const headerEnd = source.indexOf("|h", index + 2);
      const labelEnd = headerEnd >= 0 ? source.indexOf("|h", headerEnd + 2) : -1;
      if (headerEnd >= 0 && labelEnd >= 0) {
        flush();
        const key = `${scope}-${nodes.length}`;
        nodes.push({
          key,
          kind: "link",
          target: source.slice(index + 2, headerEnd),
          children: parseDescription(
            source.slice(headerEnd + 2, labelEnd),
            spellsById,
            spellDescriptionsById,
            texturesByPath,
            difficulty,
            key,
            expansionPath,
          ),
        });
        index = labelEnd + 2;
        continue;
      }
    }

    if (rest.startsWith("|n")) {
      flush();
      nodes.push({ key: `${scope}-${nodes.length}`, kind: "break" });
      index += 2;
      continue;
    }

    if (rest.startsWith("${")) {
      const close = source.indexOf("}", index + 2);
      if (close >= 0) {
        flush();
        const key = `${scope}-${nodes.length}`;
        nodes.push({
          key,
          kind: "expression",
          children: parseDescription(
            source.slice(index + 2, close),
            spellsById,
            spellDescriptionsById,
            texturesByPath,
            difficulty,
            key,
            expansionPath,
          ),
        });
        index = close + 1;
        continue;
      }
    }

    if (rest.startsWith("||")) {
      text += "|";
      index += 2;
      continue;
    }

    if (rest.startsWith("|T") || rest.startsWith("|A")) {
      const closeToken = rest.startsWith("|T") ? "|t" : "|a";
      const close = source.indexOf(closeToken, index + 2);
      if (close >= 0) {
        flush();
        const token = source.slice(index + 2, close).split(":", 1)[0] ?? "图标";
        const label =
          token
            .split("/")
            .at(-1)
            ?.replace(/\.[^.]+$/u, "") || "图标";
        nodes.push({
          key: `${scope}-${nodes.length}`,
          kind: "texture",
          label,
          src: rest.startsWith("|T") ? (texturesByPath.get(token) ?? null) : null,
        });
        index = close + 2;
        continue;
      }
    }

    if (rest.startsWith("|r")) {
      index += 2;
      continue;
    }

    if (rest.startsWith("$")) {
      const macro = rest.match(/^\$(?:(\d+))?([A-Za-z])(\d*)/u);
      if (macro) {
        flush();
        const [, spellIdRaw, code, indexRaw] = macro;
        const spellName = spellIdRaw ? spellsById.get(Number(spellIdRaw)) : undefined;
        const label = macroLabels[code] ?? `参数 ${code}`;
        const suffix = indexRaw ? `${label}${indexRaw}` : label;
        nodes.push({
          key: `${scope}-${nodes.length}`,
          kind: "text",
          value: spellName ? `【${spellName}·${suffix}】` : `【${suffix}】`,
        });
        index += macro[0].length;
        continue;
      }
    }

    text += source[index];
    index += 1;
  }

  flush();
  return nodes;
}

/** 跳过条件块边界的空行；块级条件说明本身负责提供段落间距。 */
function skipLineBreaks(source: string, start: number): number {
  let index = start;
  while (index < source.length) {
    const lineBreak = source.slice(index).match(/^(?:\r?\n[ \t]*)+/u)?.[0];
    if (!lineBreak) break;
    index += lineBreak.length;
  }
  return index;
}

function renderNodes(nodes: DescriptionNode[]): ReactNode[] {
  return nodes.map((node) => {
    switch (node.kind) {
      case "text":
        return <span key={node.key}>{node.value}</span>;
      case "break":
        return <br key={node.key} />;
      case "bullet":
        return (
          <span key={node.key} className="font-semibold text-primary">
            •{" "}
          </span>
        );
      case "color":
        return (
          <span key={node.key} style={{ color: `#${node.value.slice(2)}` }}>
            {renderNodes(node.children)}
          </span>
        );
      case "link":
        return (
          <span
            key={node.key}
            className="font-medium text-primary underline decoration-primary/40 underline-offset-2"
            title={node.target}
          >
            {renderNodes(node.children)}
          </span>
        );
      case "expression":
        return (
          <code key={node.key} className="rounded bg-muted px-1 py-0.5 text-xs">
            {renderNodes(node.children)}
          </code>
        );
      case "texture":
        return node.src ? (
          <GameIcon
            key={node.key}
            src={node.src}
            alt={node.label}
            title={node.label}
            className="mx-0.5 inline size-4 align-text-bottom object-contain"
          />
        ) : (
          <Badge key={node.key} variant="outline" className="mx-0.5 align-middle">
            {node.label}
          </Badge>
        );
      case "condition":
        return (
          <span key={node.key} className="my-2 block rounded-md border-l-2 border-primary/50 bg-muted/50 px-3 py-2">
            <Badge variant="secondary" className="mb-1">
              {mechanicDifficultiesFromCondition(node.condition)?.map(getMechanicDifficultyLabel).join(" / ") ??
                `条件 ${node.condition}`}
            </Badge>
            <span className="block">{renderNodes(node.children)}</span>
          </span>
        );
      default:
        return null;
    }
  });
}
