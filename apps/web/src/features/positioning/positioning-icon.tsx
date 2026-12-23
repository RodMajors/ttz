import { cn } from "cn";
import { GameIcon } from "@/components/game-icon";

/** 保持图标占位不变，仅裁掉贴图自带的边缘。 */
export function PositioningIcon({
  src,
  className,
  crop = true,
}: {
  src: string | null | undefined;
  className?: string;
  crop?: boolean;
}) {
  return (
    <span data-positioning-icon className={cn("inline-flex shrink-0 overflow-hidden", className)}>
      <GameIcon src={src} draggable={false} className={cn("size-full object-contain", crop && "scale-[1.14]")} />
    </span>
  );
}
