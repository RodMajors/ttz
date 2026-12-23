"use client";

import type { PositioningState } from "@ttz/contracts/positioning";
import {
  ArrowDown,
  ArrowDownToLine,
  ArrowUp,
  ArrowUpToLine,
  ClipboardPaste,
  Copy,
  Download,
  Eye,
  EyeOff,
  Focus,
  Group,
  ImageIcon,
  Layers,
  Link2,
  LockKeyhole,
  LockKeyholeOpen,
  Scissors,
  Trash2,
  Ungroup,
  Waypoints,
} from "lucide-react";
import type { ReactElement } from "react";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuGroup,
  ContextMenuItem,
  ContextMenuPortal,
  ContextMenuSeparator,
  ContextMenuSub,
  ContextMenuSubContent,
  ContextMenuSubTrigger,
  ContextMenuTrigger,
} from "@/components/ui/context-menu";
import type { TargetKind } from "./positioning-target";

export function PositioningContextMenu({
  children,
  state,
  states,
  editable,
  canPaste,
  onReset,
  onCopy,
  onPaste,
  onDelete,
  onLayer,
  onState,
  onTarget,
  onImage,
  onGroup,
  onUngroup,
}: {
  children: ReactElement;
  state?: PositioningState;
  states?: PositioningState[];
  editable: boolean;
  canPaste: boolean;
  onReset: () => void;
  onCopy: (cut: boolean) => void;
  onPaste: () => void;
  onDelete: () => void;
  onLayer: (where: "TOP" | "UP" | "DOWN" | "BOTTOM") => void;
  onState: (patch: Partial<PositioningState>) => void;
  onTarget: (kind: TargetKind) => void;
  onImage: (copy: boolean) => void;
  onGroup: () => void;
  onUngroup: () => void;
}) {
  const selectedStates = states ?? (state ? [state] : []);
  const multi = selectedStates.length > 1;
  const mutable =
    selectedStates.length > 0 && editable && selectedStates.every((entry) => !entry.locked && !entry.hidden);
  const item = "cursor-pointer rounded-sm py-1 text-xs";
  const shortcut = (key: string) => <span className="ml-auto pl-4 text-[10px] text-muted-foreground">{key}</span>;
  return (
    <ContextMenu
      modal={false}
      onOpenChange={(open) => {
        if (!open) onReset();
      }}
    >
      <ContextMenuTrigger asChild>{children}</ContextMenuTrigger>
      <ContextMenuContent aria-label="站位操作" className="min-w-40 rounded">
        <ContextMenuGroup>
          <ContextMenuItem className={item} disabled={!mutable} onSelect={() => onCopy(true)}>
            <Scissors />
            剪切
            {shortcut("Ctrl+X")}
          </ContextMenuItem>
          <ContextMenuItem className={item} disabled={!selectedStates.length} onSelect={() => onCopy(false)}>
            <Copy />
            复制
            {shortcut("Ctrl+C")}
          </ContextMenuItem>
          <ContextMenuItem className={item} disabled={!editable || !canPaste} onSelect={onPaste}>
            <ClipboardPaste />
            粘贴
            {shortcut("Ctrl+V")}
          </ContextMenuItem>
          <ContextMenuItem className={item} disabled={!mutable} onSelect={onDelete}>
            <Trash2 />
            删除
            {shortcut("Delete")}
          </ContextMenuItem>
          {multi ? (
            <ContextMenuItem className={item} disabled={!editable || !mutable} onSelect={onGroup}>
              <Group />
              组合
              {shortcut("Ctrl+G")}
            </ContextMenuItem>
          ) : null}
          {!multi && selectedStates.length === 1 ? (
            <ContextMenuItem className={item} disabled={!editable} onSelect={onUngroup}>
              <Ungroup />
              取消组合
              {shortcut("Ctrl+Shift+G")}
            </ContextMenuItem>
          ) : null}
        </ContextMenuGroup>
        <ContextMenuSeparator />
        <ContextMenuGroup>
          <ContextMenuSub>
            <ContextMenuSubTrigger className={item} disabled={!editable || !state || multi}>
              <Layers />
              图层
            </ContextMenuSubTrigger>
            <ContextMenuPortal>
              <ContextMenuSubContent className="rounded">
                <ContextMenuItem className={item} onSelect={() => onLayer("TOP")}>
                  <ArrowUpToLine />
                  移动到最上方
                </ContextMenuItem>
                <ContextMenuItem className={item} onSelect={() => onLayer("UP")}>
                  <ArrowUp />
                  向上移动
                </ContextMenuItem>
                <ContextMenuItem className={item} onSelect={() => onLayer("DOWN")}>
                  <ArrowDown />
                  向下移动
                </ContextMenuItem>
                <ContextMenuItem className={item} onSelect={() => onLayer("BOTTOM")}>
                  <ArrowDownToLine />
                  移动到最下方
                </ContextMenuItem>
                <ContextMenuSeparator />
                <ContextMenuItem className={item} onSelect={() => onState({ hidden: !state?.hidden })}>
                  {state?.hidden ? <Eye /> : <EyeOff />}
                  {state?.hidden ? "显示" : "隐藏"}
                </ContextMenuItem>
                <ContextMenuItem className={item} onSelect={() => onState({ locked: !state?.locked })}>
                  {state?.locked ? <LockKeyholeOpen /> : <LockKeyhole />}
                  {state?.locked ? "解锁" : "锁定"}
                </ContextMenuItem>
              </ContextMenuSubContent>
            </ContextMenuPortal>
          </ContextMenuSub>
          {state && (
            <>
              <ContextMenuItem className={item} disabled={!mutable} onSelect={() => onTarget("pin")}>
                <Link2 />
                链接
              </ContextMenuItem>
              <ContextMenuItem className={item} disabled={!mutable} onSelect={() => onTarget("facing")}>
                <Focus />
                面向
              </ContextMenuItem>
              <ContextMenuItem className={item} disabled={!mutable} onSelect={() => onTarget("connect")}>
                <Waypoints />
                添加连线
              </ContextMenuItem>
            </>
          )}
        </ContextMenuGroup>
        <ContextMenuSeparator />
        <ContextMenuGroup>
          <ContextMenuItem className={item} onSelect={() => onImage(true)}>
            <ImageIcon />
            复制图片
          </ContextMenuItem>
          <ContextMenuItem className={item} onSelect={() => onImage(false)}>
            <Download />
            下载图片
          </ContextMenuItem>
        </ContextMenuGroup>
      </ContextMenuContent>
    </ContextMenu>
  );
}
