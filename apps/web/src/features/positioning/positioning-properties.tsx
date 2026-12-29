"use client";

import type {
  PositioningClass,
  PositioningEntity,
  PositioningLabelStyle,
  PositioningState,
  PositioningWorldMarkerView,
} from "@ttz/contracts/positioning";
import { cn } from "cn";
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  CircleDot,
  Link2,
  Link2Off,
  Minus,
  Plus,
  Settings2,
  X,
} from "lucide-react";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/app-select";
import { ColorPicker } from "@/components/color-picker";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Separator } from "@/components/ui/separator";
import { Slider } from "@/components/ui/slider";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { updateEntitySettings } from "./board-store";
import { clamp } from "./geometry";
import { PositioningIcon } from "./positioning-icon";
import type { TargetKind, TargetMode } from "./positioning-target";
import { creatureFacing, isIcon, isRoundIcon, labelLayout, markerOf } from "./scene";

type Target = { id: string; name: string; state: PositioningState };
type Props = {
  entity: PositioningEntity;
  renderedEntity: PositioningEntity;
  state: PositioningState;
  resolved: PositioningState;
  targets: Target[];
  classes: PositioningClass[];
  markers: PositioningWorldMarkerView[];
  classColor?: string;
  activeTarget?: TargetMode;
  onTarget: (mode: TargetKind) => void;
  onState: (change: Partial<PositioningState>) => void;
  onSetting: (entity: PositioningEntity) => void;
};
const inputClass = "h-6 rounded-[4px] min-w-0 px-1.5 text-xs tabular-nums md:text-xs";
const dashOptions = [
  ["SOLID", "实线"],
  ["DASH", "虚线"],
  ["DOT", "点线"],
] as const;
const caps = [
  ["NONE", "无"],
  ["ARROW", "箭头"],
  ["DOT", "圆点"],
] as const;
const percent = (n: number) => Math.round(n * 1000) / 10;
const rounded = (n: number) => Math.round(n * 10) / 10;

/** 属性分组只展示该类型有意义的控制；标签与位置对所有图元通用。 */
export function PositioningProperties({
  entity,
  renderedEntity,
  state,
  resolved,
  targets,
  classes,
  markers,
  classColor,
  activeTarget,
  onTarget,
  onState,
  onSetting,
}: Props) {
  const settings = entity.settings;
  const [labelSettings, setLabelSettings] = useState(false);
  const text = labelLayout(renderedEntity, state, classColor);
  const swatches = classes.map(({ name, color, specs }) => ({ name, color: color ?? specs[0]?.classColor }));
  const paletteColor = (props: Omit<Parameters<typeof Color>[0], "colors">) => <Color {...props} colors={swatches} />;
  const setStyle = (change: Partial<PositioningLabelStyle>) =>
    onState({ labelStyle: { ...state.labelStyle, ...change } });
  const set = (change: Partial<PositioningEntity["settings"]>) => onSetting(updateEntitySettings(entity, change));
  const size = "width" in renderedEntity.settings ? renderedEntity.settings : null;
  const linkedSize = entity.kind === "CREATURE" || state.keepAspect !== false;
  const resize = (axis: "width" | "height", n: number) => {
    if (!size) return;
    if (entity.kind === "CREATURE") return set({ width: n, height: n });
    if (!linkedSize) return set({ [axis]: n });
    const factor = clamp(
      n / size[axis],
      Math.max(4 / size.width, 4 / size.height),
      Math.min(4000 / size.width, 4000 / size.height),
    );
    set({ width: size.width * factor, height: size.height * factor });
  };
  const setPosition = (axis: "x" | "y", value: number) => {
    const target = targets.find(({ id }) => id === state.pin?.targetId);
    const pin = target && state.pin ? { ...state.pin, x: target.state.x, y: target.state.y } : state.pin;
    onState({ x: resolved.x, y: resolved.y, [axis]: value / 100, pin });
  };
  const isArea =
    entity.kind === "CIRCLE" || entity.kind === "RECTANGLE" || entity.kind === "CONE" || entity.kind === "TRIANGLE";
  const defaultLabelAnchor = entity.kind === "TEXT" || entity.kind === "PATH" || isArea ? "CENTER" : "BOTTOM";
  const circle = entity.kind === "CIRCLE" ? entity.settings : null;
  const model = renderedEntity.kind === "CREATURE" ? creatureFacing(renderedEntity) : null;
  const gameClass = classes.find(({ id, specs }) =>
    entity.kind === "CLASS"
      ? id === entity.classId
      : entity.kind === "SPEC" && specs.some((spec) => spec.id === entity.specId),
  );
  const path = entity.kind === "PATH" ? entity.settings : null;
  const regionStrokeEnabled = "fillOpacity" in settings ? (settings.strokeEnabled ?? settings.strokeWidth > 0) : false;
  const renderedPath = renderedEntity.kind === "PATH" ? renderedEntity.settings : null;
  const length =
    renderedPath?.points.reduce(
      (sum, [x, y], i, points) => (i ? sum + Math.hypot(x - points[i - 1][0], y - points[i - 1][1]) : sum),
      0,
    ) ?? 0;
  const clearPathEnd = (end: "start" | "end") => {
    if (!path || !renderedPath) return;
    const i = end === "start" ? 0 : path.points.length - 1;
    set({
      [end === "start" ? "startTargetId" : "endTargetId"]: undefined,
      points: path.points.map((point, index) =>
        index === i
          ? [clamp(renderedPath.points[i][0], -4000, 4000), clamp(renderedPath.points[i][1], -4000, 4000)]
          : point,
      ),
    });
  };

  return (
    <div className="flex flex-col gap-2">
      {gameClass && (entity.kind === "CLASS" || entity.kind === "SPEC") && (
        <>
          <PropertySection title="专精">
            <div className="flex flex-wrap items-center gap-1">
              {[{ id: null, name: gameClass.name, iconUrl: gameClass.iconUrl }, ...gameClass.specs].map((spec) => (
                <Tooltip key={spec.id ?? "class"}>
                  <TooltipTrigger asChild>
                    <Button
                      variant="ghost"
                      size="icon-lg"
                      aria-label={spec.name}
                      aria-pressed={entity.specId === spec.id}
                      className="aria-pressed:ring-1 aria-pressed:ring-primary"
                      onClick={() =>
                        onSetting({
                          id: entity.id,
                          kind: "CLASS",
                          classId: gameClass.id,
                          specId: spec.id,
                          name: spec.name,
                          iconUrl: spec.iconUrl ?? gameClass.iconUrl,
                          settings: entity.settings,
                        })
                      }
                    >
                      {spec.iconUrl ? (
                        <PositioningIcon src={spec.iconUrl} className="size-8 rounded-full" />
                      ) : (
                        spec.name.slice(0, 1)
                      )}
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent>{spec.name}</TooltipContent>
                </Tooltip>
              ))}
            </div>
          </PropertySection>
          <Separator />
        </>
      )}
      {(isIcon(entity) && entity.kind !== "CREATURE") || isArea || path ? (
        <>
          <PropertySection title="形状">
            {isIcon(entity) && entity.kind !== "CREATURE" && (
              <Row label="轮廓">
                <Choice
                  label="图标形状"
                  value={isRoundIcon(entity, state) ? "ROUND" : "SQUARE"}
                  options={[
                    ["ROUND", "圆形"],
                    ["SQUARE", "矩形"],
                  ]}
                  onChange={(iconShape) => onState({ iconShape })}
                />
              </Row>
            )}
            {isArea && "fillOpacity" in settings && (
              <>
                {entity.kind === "CONE" && (
                  <>
                    <Row label="距离">
                      <NumberField
                        label="扇形距离"
                        value={rounded(entity.settings.width)}
                        min={4}
                        max={4000}
                        onCommit={(n) => set({ width: n, height: n })}
                      />
                    </Row>
                    <Row label="张角">
                      <NumberField
                        label="扇形角度"
                        value={entity.settings.angle}
                        min={5}
                        max={350}
                        onCommit={(angle) => set({ angle })}
                      />
                    </Row>
                  </>
                )}
                {circle && (
                  <>
                    <Row label="圆环">
                      <NumberField
                        label="镂空 %"
                        value={percent(circle.innerRatio)}
                        max={95}
                        onCommit={(n) => set({ innerRatio: n / 100 })}
                      />
                    </Row>
                    <Row label="弧度">
                      <NumberField
                        label="起始角度（顺时针，自正上方）"
                        suffix="°"
                        value={Math.round(circle.arcStartDeg ?? 0)}
                        max={360}
                        onCommit={(arcStartDeg) => set({ arcStartDeg })}
                      />
                      <NumberField
                        label="弧线占比"
                        suffix="%"
                        value={Math.round(((circle.arcSweepDeg ?? circle.sweep ?? 360) / 360) * 100)}
                        min={-100}
                        max={100}
                        onCommit={(percent) => {
                          const direction = Math.sign(percent) || Math.sign(circle.arcSweepDeg ?? 1) || 1;
                          set({ arcSweepDeg: direction * Math.max(18, (Math.abs(percent) / 100) * 360) });
                        }}
                      />
                    </Row>
                    <Row label="中心点">
                      <Check
                        label="显示中心点"
                        checked={!!circle.center}
                        onChange={(checked) => set({ center: checked ? { size: 8, color: state.color } : undefined })}
                      />
                      {circle.center && (
                        <>
                          {paletteColor({
                            label: "中心点颜色",
                            value: circle.center.color,
                            onChange: (color) => set({ center: { size: circle.center?.size ?? 8, color } }),
                          })}
                          <NumberField
                            label="中心点大小"
                            value={circle.center.size}
                            min={1}
                            max={60}
                            onCommit={(size) => set({ center: { color: circle.center?.color ?? state.color, size } })}
                          />
                        </>
                      )}
                    </Row>
                    <Row label="呼吸">
                      <Check label="呼吸效果" checked={!!circle.pulse} onChange={(pulse) => set({ pulse })} />
                    </Row>
                  </>
                )}
                <Row label="填充">
                  <Check
                    label="启用填充"
                    checked={settings.fillEnabled !== false}
                    onChange={(fillEnabled) => set({ fillEnabled })}
                  />
                  {paletteColor({
                    label: "填充颜色",
                    value: settings.fillColor ?? state.color,
                    opacity: settings.fillOpacity,
                    onChange: (fillColor, fillOpacity) => set({ fillColor, fillOpacity }),
                  })}
                </Row>
                <Row label="描边">
                  <Check
                    label="启用描边"
                    checked={regionStrokeEnabled}
                    onChange={(strokeEnabled) =>
                      set({
                        strokeEnabled,
                        ...(strokeEnabled
                          ? { strokeColor: "#000000", strokeOpacity: 1, strokeWidth: settings.strokeWidth || 3 }
                          : { strokeWidth: 0 }),
                      })
                    }
                  />
                  {regionStrokeEnabled && (
                    <>
                      {paletteColor({
                        label: "形状描边颜色",
                        value: settings.strokeColor ?? "#000000",
                        opacity: settings.strokeOpacity ?? 1,
                        onChange: (strokeColor, strokeOpacity) => set({ strokeColor, strokeOpacity }),
                      })}
                      <NumberField
                        label="描边宽度"
                        className="max-w-12"
                        value={settings.strokeWidth}
                        max={40}
                        onCommit={(strokeWidth) => set({ strokeWidth })}
                      />
                    </>
                  )}
                </Row>
                {regionStrokeEnabled && (
                  <Row label="线型">
                    <Choice
                      label="描边线型"
                      value={settings.dash ?? "SOLID"}
                      options={dashOptions}
                      onChange={(dash) => set({ dash })}
                    />
                  </Row>
                )}
              </>
            )}
            {path && (
              <>
                <Row label="线条">
                  {paletteColor({
                    label: "路径颜色",
                    value: state.color,
                    opacity: state.opacity,
                    onChange: (color, opacity) => onState({ color, opacity }),
                  })}
                  <NumberField
                    label="线宽"
                    value={path.strokeWidth}
                    min={1}
                    max={40}
                    onCommit={(strokeWidth) => set({ strokeWidth })}
                  />
                </Row>
                <Row label="描边">
                  {paletteColor({
                    label: "路径描边颜色",
                    value: path.outlineColor ?? "#111827",
                    onChange: (outlineColor) => set({ outlineColor }),
                  })}
                  <NumberField
                    label="路径描边宽度"
                    value={path.outlineWidth ?? 0}
                    max={20}
                    onCommit={(outlineWidth) => set({ outlineWidth })}
                  />
                </Row>
                <Row label="线型">
                  <Choice
                    label="路径线型"
                    value={path.dash ?? "SOLID"}
                    options={dashOptions}
                    onChange={(dash) => set({ dash })}
                  />
                </Row>
                {!path.freehand && (
                  <>
                    <Row label="长度">
                      <NumberField
                        label="路径长度"
                        value={rounded(length)}
                        min={1}
                        max={8000}
                        disabled={!!(path.startTargetId || path.endTargetId) || !length}
                        onCommit={(value) =>
                          set({
                            points: path.points.map(([x, y]) => [
                              clamp((x * value) / length, -4000, 4000),
                              clamp((y * value) / length, -4000, 4000),
                            ]),
                          })
                        }
                      />
                    </Row>
                    <Row label="端点">
                      <Choice
                        label="起点形状"
                        value={path.startCap ?? (path.arrows === "BOTH" ? "ARROW" : "NONE")}
                        options={caps}
                        onChange={(startCap) => set({ startCap })}
                      />
                      <Choice
                        label="终点形状"
                        value={path.endCap ?? (path.arrows === "NONE" ? "NONE" : "ARROW")}
                        options={caps}
                        onChange={(endCap) => set({ endCap })}
                      />
                    </Row>
                    <Row label="起点">
                      <TargetChooser
                        label="链接起点"
                        mode="path-start"
                        active={activeTarget}
                        target={targets.find(({ id }) => id === path.startTargetId)}
                        onSelect={onTarget}
                        onClear={() => clearPathEnd("start")}
                      />
                    </Row>
                    <Row label="终点">
                      <TargetChooser
                        label="链接终点"
                        mode="path-end"
                        active={activeTarget}
                        target={targets.find(({ id }) => id === path.endTargetId)}
                        onSelect={onTarget}
                        onClear={() => clearPathEnd("end")}
                      />
                    </Row>
                  </>
                )}
              </>
            )}
          </PropertySection>
          <Separator />
        </>
      ) : null}
      {model && entity.kind === "CREATURE" && (
        <>
          <PropertySection title="实体模型">
            <Row label="背景">
              <div className="flex items-center gap-1 text-xs text-muted-foreground">
                <Check
                  label="透明背景"
                  checked={entity.settings.transparentBackground ?? false}
                  onChange={(transparentBackground) => set({ transparentBackground })}
                />{" "}
                透明背景
              </div>
            </Row>
            {!entity.settings.transparentBackground && (
              <Row label="底色">
                {paletteColor({
                  label: "生物 GIF 底色",
                  value: entity.settings.backgroundColor ?? "#000000",
                  opacity: 1,
                  onChange: (backgroundColor) => set({ backgroundColor }),
                })}
              </Row>
            )}
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1 text-xs text-muted-foreground">
                <Check
                  label="隐藏圆环"
                  checked={model.hidden}
                  onChange={(hidden) => set({ facing: { ...entity.settings.facing, hidden } })}
                />{" "}
                隐藏圆环
              </div>
              <div className="flex items-center gap-1 text-xs text-muted-foreground">
                <Check
                  label="隐藏箭头"
                  checked={model.hidePointer}
                  onChange={(hidePointer) => set({ facing: { ...entity.settings.facing, hidePointer } })}
                />{" "}
                隐藏箭头
              </div>
            </div>
            <Row label="颜色">
              {paletteColor({
                label: "面向颜色",
                value: model.color,
                opacity: model.opacity,
                onChange: (color, opacity) => set({ facing: { ...entity.settings.facing, color, opacity } }),
              })}
            </Row>
            <Row label="弧度">
              <SliderField
                label="圆环角度"
                value={entity.settings.facing?.sweep ?? 90}
                min={5}
                max={360}
                onCommit={(sweep) => set({ facing: { ...entity.settings.facing, sweep } })}
              />
            </Row>
            <Row label="偏移">
              <SliderField
                label="圆环偏移"
                value={entity.settings.facing?.offset ?? 5}
                min={0}
                max={100}
                onCommit={(offset) => set({ facing: { ...entity.settings.facing, offset } })}
              />
            </Row>
          </PropertySection>
          <Separator />
        </>
      )}
      <PropertySection title="标签">
        <Row label="文字">
          <Input
            aria-label="文字"
            className={inputClass}
            value={state.label}
            maxLength={120}
            onChange={(event) => onState({ label: event.target.value })}
            onKeyDown={blurOnEnter}
          />
          <Button
            type="button"
            size="icon-xs"
            variant="ghost"
            aria-label="文字设置"
            aria-expanded={labelSettings}
            className="rounded-[4px]"
            onClick={() => setLabelSettings(!labelSettings)}
          >
            <Settings2 />
          </Button>
        </Row>
        {labelSettings && (
          <>
            <Row label="字体">
              <Choice
                label="字体"
                value={state.labelStyle?.font ?? "SANS"}
                options={[
                  ["SANS", "无衬线"],
                  ["SERIF", "衬线"],
                  ["MONO", "等宽"],
                ]}
                onChange={(font) => setStyle({ font })}
              />
            </Row>
            <Row label="字号">
              <div className="flex w-28 items-center rounded-[4px] border">
                <Button
                  size="icon-xs"
                  variant="ghost"
                  aria-label="减小字号"
                  disabled={text.size <= 8}
                  onClick={() => setStyle({ size: Math.max(8, text.size - 1) })}
                >
                  <Minus />
                </Button>
                <NumberField
                  label="字号"
                  value={text.size}
                  min={8}
                  max={200}
                  className="[&_input]:border-transparent [&_input]:text-center"
                  onCommit={(size) => setStyle({ size })}
                />
                <Button
                  size="icon-xs"
                  variant="ghost"
                  aria-label="增大字号"
                  disabled={text.size >= 200}
                  onClick={() => setStyle({ size: Math.min(200, text.size + 1) })}
                >
                  <Plus />
                </Button>
              </div>
            </Row>
            <Row label="颜色">
              {paletteColor({
                label: "文字颜色",
                value: text.color,
                opacity: text.opacity,
                onChange: (color, opacity) => setStyle({ color, opacity }),
              })}
            </Row>
            <Row label="描边">
              <Check
                label="启用文字描边"
                checked={state.labelStyle?.strokeEnabled ?? text.strokeWidth > 0}
                onChange={(strokeEnabled) =>
                  setStyle({
                    strokeEnabled,
                    ...(strokeEnabled && !state.labelStyle?.strokeWidth ? { strokeWidth: 3 } : {}),
                  })
                }
              />
              {paletteColor({
                label: "文字描边颜色",
                value: text.strokeColor,
                opacity: text.strokeOpacity,
                onChange: (strokeColor, strokeOpacity) => setStyle({ strokeColor, strokeOpacity }),
              })}
              <NumberField
                label="文字描边宽度"
                value={state.labelStyle?.strokeWidth ?? 3}
                max={16}
                className="max-w-12"
                onCommit={(strokeWidth) => setStyle({ strokeWidth })}
              />
            </Row>
            <Row label="阴影">
              <Check
                label="启用文字阴影"
                checked={state.labelStyle?.shadowEnabled ?? text.shadowBlur > 0}
                onChange={(shadowEnabled) =>
                  setStyle({
                    shadowEnabled,
                    ...(shadowEnabled && !state.labelStyle?.shadowBlur ? { shadowBlur: 3 } : {}),
                  })
                }
              />
              {paletteColor({
                label: "文字阴影颜色",
                value: text.shadowColor,
                opacity: text.shadowOpacity,
                onChange: (shadowColor, shadowOpacity) => setStyle({ shadowColor, shadowOpacity }),
              })}
              <NumberField
                label="文字阴影大小"
                value={state.labelStyle?.shadowBlur ?? 3}
                max={40}
                className="max-w-12"
                onCommit={(shadowBlur) => setStyle({ shadowBlur })}
              />
            </Row>
            <Row label="位置">
              <Choice
                label="文字位置"
                value={state.labelStyle?.anchor ?? defaultLabelAnchor}
                options={[
                  ["TOP", "上方", <ArrowUp key="ArrowUp" />],
                  ["BOTTOM", "下方", <ArrowDown key="ArrowDown" />],
                  ["LEFT", "左侧", <ArrowLeft key="ArrowLeft" />],
                  ["RIGHT", "右侧", <ArrowRight key="ArrowRight" />],
                  ["CENTER", "居中", <CircleDot key="CircleDot" />],
                ]}
                onChange={(anchor) => setStyle({ anchor })}
              />
              {(state.labelStyle?.anchor ?? defaultLabelAnchor) !== "CENTER" && (
                <NumberField
                  label="文字间距"
                  value={state.labelStyle?.gap ?? 2}
                  max={100}
                  className="max-w-12"
                  onCommit={(gap) => setStyle({ gap })}
                />
              )}
            </Row>
            <Row label="对齐">
              <Choice
                label="水平对齐"
                value={state.labelStyle?.align ?? "AUTO"}
                options={[
                  ["AUTO", "自动"],
                  ["LEFT", "左对齐"],
                  ["CENTER", "水平居中"],
                  ["RIGHT", "右对齐"],
                ]}
                onChange={(align) => setStyle({ align: align === "AUTO" ? undefined : align })}
              />
              <Choice
                label="垂直对齐"
                value={state.labelStyle?.vertical ?? "AUTO"}
                options={[
                  ["AUTO", "自动"],
                  ["TOP", "顶部"],
                  ["MIDDLE", "垂直居中"],
                  ["BOTTOM", "底部"],
                ]}
                onChange={(vertical) => setStyle({ vertical: vertical === "AUTO" ? undefined : vertical })}
              />
            </Row>
          </>
        )}
      </PropertySection>
      <Separator />
      <PropertySection title="位置大小">
        <Row label="位置" columns>
          <NumberField
            prefix="X"
            label="横向 %"
            value={percent(resolved.x)}
            max={100}
            onCommit={(n) => setPosition("x", n)}
          />
          <NumberField
            prefix="Y"
            label="纵向 %"
            value={percent(resolved.y)}
            max={100}
            onCommit={(n) => setPosition("y", n)}
          />
        </Row>
        {size && entity.kind !== "CONE" ? (
          <Row label="大小" columns>
            <NumberField
              prefix="W"
              label="宽度"
              value={rounded(size.width)}
              min={4}
              max={4000}
              onCommit={(n) => resize("width", n)}
            />
            <NumberField
              prefix="H"
              label="高度"
              value={rounded(size.height)}
              min={4}
              max={4000}
              onCommit={(n) => resize("height", n)}
            />
            <Button
              variant="ghost"
              size="icon-xs"
              aria-label="保持宽高比"
              aria-pressed={linkedSize}
              disabled={entity.kind === "CREATURE"}
              onClick={() => onState({ keepAspect: !linkedSize })}
            >
              {linkedSize ? <Link2 /> : <Link2Off />}
            </Button>
          </Row>
        ) : null}
        <Row label="旋转" columns>
          <NumberField
            suffix="°"
            label="角度"
            value={rounded(resolved.rotationDeg)}
            min={-360}
            max={360}
            disabled={!!state.facingId}
            onCommit={(rotationDeg) => onState({ rotationDeg })}
          />
        </Row>
        <Row label="链接">
          <TargetChooser
            label="链接实体"
            mode="pin"
            active={activeTarget}
            target={targets.find(({ id }) => id === state.pin?.targetId)}
            onSelect={onTarget}
            onClear={() => onState({ pin: undefined, x: resolved.x, y: resolved.y })}
          />
        </Row>
        <Row label="面向">
          <TargetChooser
            label="面向实体"
            mode="facing"
            active={activeTarget}
            target={targets.find(({ id }) => id === state.facingId)}
            onSelect={onTarget}
            onClear={() => onState({ facingId: undefined, rotationDeg: resolved.rotationDeg })}
          />
        </Row>
        <Row label="锁定">
          <Check label="锁定图元" checked={state.locked} onChange={(locked) => onState({ locked })} />
        </Row>
        <Row label="不透明度" columns>
          <NumberField
            suffix="%"
            label="不透明度 %"
            value={percent(state.opacity)}
            max={100}
            onCommit={(n) => onState({ opacity: n / 100 })}
          />
        </Row>
        {entity.kind !== "WORLD_MARKER" && (
          <Row label="目标标记">
            <Choice
              label="目标标记"
              value={String(markerOf(entity, state) ?? "NONE")}
              options={[
                ["NONE", "无"],
                ...markers.map(
                  ({ number, label, iconUrl }) =>
                    [
                      String(number),
                      label,
                      <PositioningIcon key={number} src={iconUrl} crop={false} className="size-4" />,
                    ] as const,
                ),
              ]}
              onChange={(value) => onState({ targetMarker: value === "NONE" ? null : Number(value) })}
            />
          </Row>
        )}
      </PropertySection>
      {!!state.connections?.length && (
        <>
          <Separator />
          <PropertySection title="连线">
            {state.connections.map((line) => {
              const update = (patch?: Partial<typeof line>) =>
                onState({
                  connections: state.connections?.flatMap((entry) =>
                    entry.targetId !== line.targetId ? [entry] : patch ? [{ ...entry, ...patch }] : [],
                  ),
                });
              return (
                <div key={line.targetId} className="flex flex-col gap-1 rounded-[4px] border p-1">
                  <div className="flex min-w-0 items-center justify-between gap-1 text-xs">
                    <span className="truncate">
                      {targets.find(({ id }) => id === line.targetId)?.name ?? "目标实体"}
                    </span>
                    <Button size="icon-xs" variant="ghost" aria-label="删除连线" onClick={() => update()}>
                      <X />
                    </Button>
                  </div>
                  <Row label="线型">
                    <Choice
                      label="连线线型"
                      value={line.dash ?? "SOLID"}
                      options={dashOptions}
                      onChange={(dash) => update({ dash })}
                    />
                  </Row>
                  <Row label="颜色">
                    {paletteColor({
                      label: "连线颜色",
                      value: line.color ?? "#7dd3fc",
                      opacity: line.opacity ?? 1,
                      onChange: (color, opacity) => update({ color, opacity }),
                    })}
                  </Row>
                  <Row label="粗细">
                    <NumberField
                      label="连线粗细"
                      min={1}
                      max={40}
                      value={line.width ?? 3}
                      onCommit={(width) => update({ width })}
                    />
                  </Row>
                </div>
              );
            })}
          </PropertySection>
        </>
      )}
    </div>
  );
}

function PropertySection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section aria-label={title} className="flex flex-col gap-1.5">
      <h3 className="text-xs font-medium text-muted-foreground">{title}</h3>
      {children}
    </section>
  );
}

export function Row({ label, children, columns }: { label: string; children: ReactNode; columns?: boolean }) {
  return (
    <div className="grid grid-cols-[3.45rem_minmax(0,1fr)] items-center gap-1 text-xs">
      <span className="text-muted-foreground">{label}</span>
      <div
        className={
          columns
            ? "grid min-w-0 grid-cols-[minmax(0,1fr)_minmax(0,1fr)_1.5rem] items-center gap-1"
            : "flex min-w-0 items-center gap-1"
        }
      >
        {children}
      </div>
    </div>
  );
}

export function NumberField({
  prefix,
  suffix,
  label,
  value,
  min = 0,
  max,
  disabled,
  className,
  onCommit,
}: {
  prefix?: string;
  suffix?: string;
  label: string;
  value: number | null;
  min?: number;
  max: number;
  disabled?: boolean;
  className?: string;
  onCommit: (n: number) => void;
}) {
  const [draft, setDraft] = useState(value === null ? "" : String(value));
  const focused = useRef(false);
  useEffect(() => {
    if (!focused.current) setDraft(value === null ? "" : String(value));
  }, [value]);
  return (
    <div className={cn("relative min-w-0 flex-1", className)}>
      {prefix && (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute top-1/2 left-1.5 -translate-y-1/2 text-[10px] text-muted-foreground"
        >
          {prefix}
        </span>
      )}
      <Tooltip>
        <TooltipTrigger asChild>
          <Input
            className={`${inputClass} [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none ${prefix ? "ps-4" : ""} ${suffix ? "pe-5" : ""}`}
            aria-label={label}
            type="number"
            step="any"
            min={min}
            max={max}
            value={draft}
            placeholder={value === null ? "混合" : undefined}
            disabled={disabled}
            onFocus={() => {
              focused.current = true;
            }}
            onKeyDown={blurOnEnter}
            onChange={(event) => {
              setDraft(event.target.value);
              const parsed = event.target.valueAsNumber;
              if (Number.isFinite(parsed)) onCommit(clamp(parsed, min, max));
            }}
            onBlur={(event) => {
              focused.current = false;
              const parsed = event.target.valueAsNumber;
              if (!Number.isFinite(parsed)) {
                setDraft(value === null ? "" : String(value));
                return;
              }
              const n = clamp(parsed, min, max);
              setDraft(String(n));
              if (n !== value) onCommit(n);
            }}
          />
        </TooltipTrigger>
        <TooltipContent side="left">{label}</TooltipContent>
      </Tooltip>
      {suffix && (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute top-1/2 right-1.5 -translate-y-1/2 text-[10px] text-muted-foreground"
        >
          {suffix}
        </span>
      )}
    </div>
  );
}

function blurOnEnter(event: React.KeyboardEvent<HTMLInputElement>) {
  if (event.key === "Enter") event.currentTarget.blur();
}

function Choice<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: ReadonlyArray<readonly [T, string, ReactNode?]>;
  onChange: (value: T) => void;
}) {
  return (
    <Select
      aria-label={label}
      className="min-w-0 flex-1"
      value={value}
      onValueChange={(key) => {
        const matched = options.find(([id]) => id === key);
        if (matched) onChange(matched[0]);
      }}
    >
      <SelectTrigger
        aria-label={label}
        size="sm"
        className="w-full min-w-0 gap-1 px-1.5 text-xs data-[size=sm]:h-6 data-[size=sm]:rounded-sm"
      >
        <SelectValue>
          {() => {
            const selected = options.find(([id]) => id === value);
            return (
              selected && (
                <span className="flex items-center gap-1 whitespace-nowrap [&_svg]:size-3.5">
                  {selected[2]}
                  {selected[1]}
                </span>
              )
            );
          }}
        </SelectValue>
      </SelectTrigger>
      <SelectContent className="min-w-max rounded-sm [&_[data-slot=select-group]]:p-0 [&_[data-slot=select-item]]:min-w-max [&_[data-slot=select-item]]:rounded-sm [&_[data-slot=select-item]]:py-1 [&_[data-slot=select-item]]:pr-6 [&_[data-slot=select-item]]:pl-1.5 [&_[data-slot=select-item]]:text-xs [&_[data-slot=select-item]>span]:overflow-visible [&_[data-slot=select-item]>span]:whitespace-nowrap">
        <SelectGroup>
          {options.map(([key, name, icon]) => (
            <SelectItem value={key} key={key} textValue={name}>
              <span className="inline-flex max-w-full items-center gap-1.5 whitespace-nowrap [&_svg]:size-3.5">
                {icon}
                {name}
              </span>
            </SelectItem>
          ))}
        </SelectGroup>
      </SelectContent>
    </Select>
  );
}

function Check({ label, checked, onChange }: { label: string; checked: boolean; onChange: (value: boolean) => void }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Checkbox
          aria-label={label}
          className="size-3.5 after:inset-0"
          checked={checked}
          onCheckedChange={(value) => onChange(value === true)}
        />
      </TooltipTrigger>
      <TooltipContent side="top">{label}</TooltipContent>
    </Tooltip>
  );
}

export function Color({
  value,
  ...props
}: Omit<Parameters<typeof ColorPicker>[0], "value"> & { value: string | null }) {
  return <ColorPicker value={value ?? "#38bdf8"} {...props} />;
}

function TargetChooser({
  label,
  mode,
  active,
  target,
  onSelect,
  onClear,
}: {
  label: string;
  mode: TargetKind;
  active?: TargetMode;
  target?: Target;
  onSelect: (mode: TargetKind) => void;
  onClear: () => void;
}) {
  return (
    <>
      <Button
        variant="outline"
        size="xs"
        aria-label={label}
        aria-pressed={active?.kind === mode}
        className={cn(
          "h-6 min-w-0 flex-1 justify-center rounded-[4px] border-dashed",
          active?.kind === mode && "border-sky-500 text-sky-600 dark:text-sky-400",
        )}
        onClick={() => onSelect(mode)}
      >
        <span className="truncate">{active?.kind === mode ? "点击选择一个目标" : (target?.name ?? "选择实体")}</span>
      </Button>
      {target && (
        <Button variant="ghost" size="icon-xs" aria-label={`清除${label}`} onClick={onClear}>
          <X />
        </Button>
      )}
    </>
  );
}

function SliderField({
  label,
  value,
  min,
  max,
  onCommit,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  onCommit: (value: number) => void;
}) {
  const [draft, setDraft] = useState<number>();
  return (
    <>
      <Slider
        aria-label={label}
        className="min-w-0 flex-1"
        min={min}
        max={max}
        value={[draft ?? value]}
        onValueChange={([n]) => setDraft(n)}
        onValueCommit={([n]) => {
          onCommit(n);
          setDraft(undefined);
        }}
      />
      <NumberField
        className="w-12 flex-none"
        label={`${label}数值`}
        min={min}
        max={max}
        value={draft ?? value}
        onCommit={onCommit}
      />
    </>
  );
}
